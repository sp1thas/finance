import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTempHome } from "./helpers";

/** The one-time first-run setup code (#115). Synthetic passwords only. */
let setupCode: typeof import("@/lib/auth/setup-code");
let store: typeof import("@/lib/auth/store");

beforeAll(async () => {
  useTempHome("setup-code");
  delete process.env.PENNYLOOM_PASSWORD;
  setupCode = await import("@/lib/auth/setup-code");
  store = await import("@/lib/auth/store");
});

beforeEach(() => setupCode.clearSetupCode());

describe("setup code format", () => {
  it("has at least 128 bits in typable groups of four", () => {
    expect(setupCode.SETUP_CODE_BITS).toBeGreaterThanOrEqual(128);
    const code = setupCode.generateSetupCode();
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){6}$/);
  });

  it("is different every time", () => {
    const codes = new Set(Array.from({ length: 200 }, () => setupCode.generateSetupCode()));
    expect(codes.size).toBe(200);
  });

  it("forgives case, spaces, dashes and look-alike letters", () => {
    expect(setupCode.normaliseSetupCode(" ab0c-1dEf ghjk ")).toBe("AB0C1DEFGHJK");
    expect(setupCode.normaliseSetupCode("o0-iI-lL")).toBe("001111");
  });
});

describe("issuing and checking", () => {
  it("prints the code once with a greppable prefix and keeps only a hash", () => {
    const lines: string[] = [];
    const code = setupCode.issueSetupCode((line) => lines.push(line));
    expect(lines[0]).toBe(`${setupCode.SETUP_CODE_LOG_PREFIX} ${code}`);
    expect(lines.join("\n").match(new RegExp(code, "g"))).toHaveLength(1);
    const cache = (globalThis as { __pennyloomSetupCode?: { hash: Buffer | null } }).__pennyloomSetupCode;
    expect(cache?.hash?.length).toBe(32);
    expect(cache?.hash?.toString()).not.toContain(code);
  });

  it("accepts the code as typed by a person and refuses anything else", () => {
    const code = setupCode.issueSetupCode(() => {});
    expect(setupCode.verifySetupCode(code)).toBe(true);
    expect(setupCode.verifySetupCode(code.toLowerCase().replace(/-/g, " "))).toBe(true);
    expect(setupCode.verifySetupCode(code.slice(0, -1))).toBe(false);
    expect(setupCode.verifySetupCode("")).toBe(false);
    expect(setupCode.verifySetupCode(undefined)).toBe(false);
    expect(setupCode.verifySetupCode(42)).toBe(false);
    expect(setupCode.verifySetupCode(`${code}${" ".repeat(200)}`)).toBe(false);
  });

  it("refuses every code when none was issued or after it was cleared", () => {
    expect(setupCode.verifySetupCode(setupCode.generateSetupCode())).toBe(false);
    const code = setupCode.issueSetupCode(() => {});
    setupCode.clearSetupCode();
    expect(setupCode.verifySetupCode(code)).toBe(false);
  });

  it("a new code replaces the previous one", () => {
    const first = setupCode.issueSetupCode(() => {});
    const second = setupCode.issueSetupCode(() => {});
    expect(setupCode.verifySetupCode(first)).toBe(false);
    expect(setupCode.verifySetupCode(second)).toBe(true);
  });
});

describe("ensureSetupCode", () => {
  it("prints a code once on a fresh install, then stays quiet", async () => {
    const lines: string[] = [];
    await setupCode.ensureSetupCode((line) => lines.push(line));
    await setupCode.ensureSetupCode((line) => lines.push(line));
    expect(lines.filter((line) => line.startsWith(setupCode.SETUP_CODE_LOG_PREFIX))).toHaveLength(1);
    expect(setupCode.hasSetupCode()).toBe(true);
  });

  it("an ignored (too short) PENNYLOOM_PASSWORD still gets a code", async () => {
    process.env.PENNYLOOM_PASSWORD = "short";
    try {
      const lines: string[] = [];
      await setupCode.ensureSetupCode((line) => lines.push(line));
      expect(store.isConfigured()).toBe(false);
      expect(lines[0]).toContain(setupCode.SETUP_CODE_LOG_PREFIX);
    } finally {
      delete process.env.PENNYLOOM_PASSWORD;
    }
  });

  it("never prints a code when PENNYLOOM_PASSWORD seeds the password, and forgets a stale one", async () => {
    setupCode.issueSetupCode(() => {});
    process.env.PENNYLOOM_PASSWORD = "synthetic headless password";
    try {
      const lines: string[] = [];
      await setupCode.ensureSetupCode((line) => lines.push(line));
      expect(lines).toEqual([]);
      expect(store.isConfigured()).toBe(true);
      expect(setupCode.hasSetupCode()).toBe(false);
    } finally {
      delete process.env.PENNYLOOM_PASSWORD;
    }
  });
});
