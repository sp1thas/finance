import { beforeAll, describe, expect, it } from "vitest";
import { jsonRequest, readBody, useTempHome } from "@/lib/__tests__/helpers";

/** The backup routes against a temp ledger (auth is enforced by the proxy, covered in proxy-auth tests). */
type Mods = {
  backup: typeof import("@/app/api/backup/route");
  config: typeof import("@/app/api/backup/config/route");
  db: ReturnType<typeof import("@/db").getDb>;
};
let m: Mods;

beforeAll(async () => {
  useTempHome("api-backup");
  m = {
    backup: await import("@/app/api/backup/route"),
    config: await import("@/app/api/backup/config/route"),
    db: (await import("@/db")).getDb(),
  };
});

type Overview = { snapshots: Record<string, unknown>[]; intervalHours: number; keep: number };

describe("/api/backup", () => {
  it("lists nothing at first, then the snapshot it just took, without file paths", async () => {
    const empty = await readBody<Overview>(await m.backup.GET());
    expect(empty.snapshots).toEqual([]);
    expect(empty.intervalHours).toBeGreaterThanOrEqual(0);
    expect(empty.keep).toBeGreaterThanOrEqual(1);

    const created = await m.backup.POST();
    expect(created.status).toBe(201);
    const { snapshot } = await readBody<{ snapshot: Record<string, unknown> }>(created);
    expect(snapshot.reason).toBe("manual");
    expect(snapshot).not.toHaveProperty("path");

    const listed = await readBody<Overview>(await m.backup.GET());
    expect(listed.snapshots).toHaveLength(1);
    expect(listed.snapshots[0].name).toBe(snapshot.name);
    expect(listed.snapshots[0]).not.toHaveProperty("path");
  });
});

describe("/api/backup/config", () => {
  it("downloads the config as a JSON attachment and restores it", async () => {
    m.db.$client
      .prepare("INSERT INTO household_context (id, name, updated_at) VALUES ('household', 'Example household', ?)")
      .run("2025-01-01T00:00:00.000Z");

    const download = await m.config.GET();
    expect(download.headers.get("content-disposition")).toMatch(/attachment; filename="pennyloom-config-.*\.json"/);
    const text = await download.text();
    const backup = JSON.parse(text);
    expect(backup.format).toBe("pennyloom-config");
    expect(backup.tables.household_context).toHaveLength(1);

    const restored = await m.config.POST(jsonRequest("POST", "/api/backup/config", text));
    expect(restored.status).toBe(200);
    const { restored: counts } = await readBody<{ restored: Record<string, { added: number; skipped: number }> }>(restored);
    expect(counts.household_context).toEqual({ added: 0, skipped: 1 });
  });

  it("rejects a body that is not JSON or not a config backup", async () => {
    const notJson = await m.config.POST(jsonRequest("POST", "/api/backup/config", "{nope"));
    expect(notJson.status).toBe(422);
    expect((await readBody(notJson)).error).toMatch(/not valid JSON/);

    const wrong = await m.config.POST(jsonRequest("POST", "/api/backup/config", { hello: "world" }));
    expect(wrong.status).toBe(422);
    expect((await readBody(wrong)).error).toMatch(/Not a Pennyloom config backup/);
  });
});

describe("backup schedule", () => {
  it("does not start when the interval is 0, and reads the interval from the environment", async () => {
    const { backupIntervalHours, startBackupSchedule } = await import("@/lib/server/backup-schedule");
    const previous = process.env.PENNYLOOM_BACKUP_INTERVAL_HOURS;
    try {
      process.env.PENNYLOOM_BACKUP_INTERVAL_HOURS = "0";
      expect(backupIntervalHours()).toBe(0);
      startBackupSchedule();
      expect((globalThis as { __pennyloomBackupTimer?: unknown }).__pennyloomBackupTimer).toBeUndefined();
      process.env.PENNYLOOM_BACKUP_INTERVAL_HOURS = "nonsense";
      expect(backupIntervalHours()).toBe(24);
      process.env.PENNYLOOM_BACKUP_INTERVAL_HOURS = "6";
      expect(backupIntervalHours()).toBe(6);
    } finally {
      if (previous === undefined) delete process.env.PENNYLOOM_BACKUP_INTERVAL_HOURS;
      else process.env.PENNYLOOM_BACKUP_INTERVAL_HOURS = previous;
    }
  });
});
