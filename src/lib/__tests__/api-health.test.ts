import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readBody, useTempHome } from "./helpers";

let health: typeof import("@/app/api/health/route");
let db: typeof import("@/db");

beforeAll(async () => {
  useTempHome("health");
  health = await import("@/app/api/health/route");
  db = await import("@/db");
});

afterEach(() => vi.restoreAllMocks());

describe("GET /api/health", () => {
  it("answers only { ok: true } and is never cached", async () => {
    const response = await health.GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await readBody(response)).toEqual({ ok: true });
  });

  it("answers 503 { ok: false } without details when the database cannot be used", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = db.getDb().$client;
    vi.spyOn(client, "prepare").mockImplementation(() => {
      throw new Error("SQLITE_READONLY: /secret/path/db.sqlite");
    });
    const response = await health.GET();
    expect(response.status).toBe(503);
    expect(await readBody(response)).toEqual({ ok: false });
  });
});
