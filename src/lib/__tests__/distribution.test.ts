import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { parse as parseToml } from "smol-toml";
import { parse as parseYaml } from "yaml";
import { describe, expect, it } from "vitest";

/**
 * The platform listings in deploy/ (Unraid, Umbrel, YunoHost) must parse and describe the same
 * container as the Dockerfile and docker-compose.yml: image, pinned release, port, data volume,
 * hardening and the environment variables the app actually reads.
 */

const ROOT = join(__dirname, "..", "..", "..");
const IMAGE = "ghcr.io/sp1thas/pennyloom";
/** The release the listings pin. Bump it together with every file in deploy/. */
const RELEASE = "0.9.0-beta.1";
const RAW_MAIN = "https://raw.githubusercontent.com/sp1thas/pennyloom/main/";

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

type Compose = {
  services: Record<string, Record<string, unknown>>;
};

const dockerfile = read("Dockerfile");
const compose = parseYaml(read("docker-compose.yml")) as Compose;
const service = compose.services.pennyloom;

function dockerfileValue(pattern: RegExp): string {
  const match = dockerfile.match(pattern);
  if (!match) throw new Error(`Dockerfile does not match ${pattern}`);
  return match[1];
}

const PORT = Number(dockerfileValue(/^EXPOSE\s+(\d+)\s*$/m));
const DATA = dockerfileValue(/^VOLUME\s+\["([^"]+)"\]/m);

/** Every `process.env.X` the app (not the tests) reads. */
function envVarsReadBySource(): Set<string> {
  const names = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (entry === "__tests__" || entry === "node_modules") continue;
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.ts$/.test(entry)) {
        for (const m of readFileSync(path, "utf8").matchAll(/process\.env\.([A-Z0-9_]+)/g)) names.add(m[1]);
      }
    }
  };
  walk(join(ROOT, "src"));
  return names;
}
const APP_ENV = envVarsReadBySource();

describe("reference container (Dockerfile and docker-compose.yml)", () => {
  it("agrees on port, data volume and image", () => {
    expect(PORT).toBe(3000);
    expect(DATA).toBe("/data");
    expect(dockerfileValue(/TXN_HOME=(\S+)/)).toBe(DATA);
    expect(dockerfileValue(/PORT=(\d+)/)).toBe(String(PORT));
    expect(String(service.image)).toMatch(new RegExp(`^${IMAGE}:`));
    expect(service.ports).toContain(`127.0.0.1:${PORT}:${PORT}`);
    expect((service.volumes as string[]).some((v) => v.endsWith(`:${DATA}`))).toBe(true);
  });

  it("only passes environment variables the app reads", () => {
    for (const name of Object.keys(service.environment as object)) expect(APP_ENV).toContain(name);
  });
});

describe("Unraid template", () => {
  const xml = read("deploy/unraid/pennyloom.xml");

  it("is well-formed XML", () => {
    expect(XMLValidator.validate(xml)).toBe(true);
  });

  const parsed = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "" }).parse(xml) as {
    Container: Record<string, unknown> & { Config: Array<Record<string, string>> };
  };
  const container = parsed.Container;
  const configs = container.Config;
  const byType = (type: string) => configs.filter((c) => c.Type === type);

  it("pins the release image, not latest", () => {
    expect(container.Repository).toBe(`${IMAGE}:${RELEASE}`);
  });

  it("maps the container port and the data volume", () => {
    const ports = byType("Port");
    expect(ports).toHaveLength(1);
    expect(Number(ports[0].Target)).toBe(PORT);
    expect(String(container.WebUI)).toContain(`[PORT:${PORT}]`);

    const paths = byType("Path");
    expect(paths).toHaveLength(1);
    expect(paths[0].Target).toBe(DATA);
    expect(paths[0].Default).toBe("/mnt/user/appdata/pennyloom");
  });

  it("requires a masked sign-in password and only sets variables the app reads", () => {
    const variables = byType("Variable");
    const password = variables.find((v) => v.Target === "PENNYLOOM_PASSWORD");
    expect(password).toMatchObject({ Required: "true", Mask: "true" });
    for (const v of variables) expect(APP_ENV).toContain(v.Target);
    for (const name of ["OPENROUTER_API_KEY", "LLM_API_KEY"]) {
      expect(variables.find((v) => v.Target === name)?.Mask).toBe("true");
    }
  });

  it("keeps the compose hardening", () => {
    const extra = String(container.ExtraParams);
    expect(extra).toContain("--read-only");
    expect(extra).toContain("--cap-drop=ALL");
    expect(extra).toContain("no-new-privileges:true");
    for (const mount of service.tmpfs as string[]) expect(extra).toContain(`--tmpfs ${mount}`);
    expect(container.Privileged).toBe(false);
  });

  it("points its template and icon URLs at files in this repository", () => {
    for (const key of ["TemplateURL", "Icon"]) {
      const url = String(container[key]);
      expect(url.startsWith(RAW_MAIN)).toBe(true);
      expect(existsSync(join(ROOT, url.slice(RAW_MAIN.length)))).toBe(true);
    }
  });
});

describe("Umbrel app", () => {
  const dir = "deploy/umbrel/pennyloom";
  const manifest = parseYaml(read(`${dir}/umbrel-app.yml`)) as Record<string, unknown>;
  const umbrel = parseYaml(read(`${dir}/docker-compose.yml`)) as Compose;

  it("has a manifest matching its folder and the release", () => {
    expect(manifest.id).toBe("pennyloom");
    expect(manifest.version).toBe(RELEASE);
    expect(manifest.manifestVersion).toBe(1);
    expect(Number(manifest.port)).not.toBe(PORT);
    expect(manifest.deterministicPassword).toBe(true);
    for (const key of ["name", "tagline", "description", "category", "repo", "support", "developer"]) {
      expect(String(manifest[key] ?? "")).not.toBe("");
    }
  });

  it("routes app_proxy to the web container port", () => {
    const proxy = umbrel.services.app_proxy.environment as Record<string, unknown>;
    expect(proxy.APP_HOST).toBe(`${manifest.id}_web_1`);
    expect(Number(proxy.APP_PORT)).toBe(PORT);
    // Umbrel's sign-in stays on; no blanket opt-out.
    expect(proxy.PROXY_AUTH_ADD).toBeUndefined();
    expect(proxy.PROXY_AUTH_WHITELIST).toBe("/api/mcp");
  });

  const web = umbrel.services.web;

  it("pins the release image (optionally with a digest) and never builds", () => {
    const [ref, digest] = String(web.image).split("@");
    expect(ref).toBe(`${IMAGE}:${RELEASE}`);
    if (digest !== undefined) expect(digest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(web.build).toBeUndefined();
  });

  it("persists data under APP_DATA_DIR and seeds the password from APP_PASSWORD", () => {
    expect(web.volumes).toEqual([`\${APP_DATA_DIR}/data:${DATA}`]);
    expect(existsSync(join(ROOT, dir, "data", ".gitkeep"))).toBe(true);
    expect(web.environment).toEqual({ PENNYLOOM_PASSWORD: "${APP_PASSWORD}" });
  });

  it("keeps the compose hardening", () => {
    expect(web.read_only).toBe(true);
    expect(web.tmpfs).toEqual(service.tmpfs);
    expect(web.cap_drop).toEqual(service.cap_drop);
    expect(web.security_opt).toEqual(service.security_opt);
    expect(web.ports).toBeUndefined();
  });
});

describe("YunoHost manifest draft", () => {
  // The nested TOML shape is checked by the assertions below.
  const manifest = parseToml(read("deploy/yunohost/manifest.toml")) as Record<string, any>;

  it("is packaging format 2 for the release", () => {
    expect(manifest.packaging_format).toBe(2);
    expect(manifest.id).toBe("pennyloom");
    expect(manifest.version).toBe(`${RELEASE}~ynh1`);
    expect(manifest.resources.sources.main.url).toBe(
      `https://github.com/sp1thas/pennyloom/archive/refs/tags/v${RELEASE}.tar.gz`,
    );
  });

  it("uses the app port, a data dir and asks for the first password", () => {
    expect(manifest.resources.ports.main.default).toBe(PORT);
    expect(manifest.resources.data_dir).toBeDefined();
    expect(manifest.install.password.type).toBe("password");
    expect(manifest.install.init_main_permission.default).toBe("admins");
    expect(manifest.resources.permissions.mcp.url).toBe("/api/mcp");
  });
});

describe("listings never float on latest", () => {
  it("pins every deploy file to the release", () => {
    const files = [
      "deploy/unraid/pennyloom.xml",
      "deploy/umbrel/pennyloom/docker-compose.yml",
      "deploy/yunohost/manifest.toml",
    ];
    for (const file of files) {
      const text = read(file);
      expect(text).not.toMatch(/pennyloom:latest/);
      expect(text).toContain(RELEASE);
    }
  });
});
