import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { PublicError } from "../errors";
import { fail } from "../server/http";

afterEach(() => vi.restoreAllMocks());

describe("fail()", () => {
  it("never leaks paths, SQL or stack text from unexpected errors, and logs them under an id", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const secret = new Error("SQLITE_ERROR: no such table: users at /Users/me/app/db.ts:12");
    const response = fail(secret);
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: string };
    expect(body.error).not.toMatch(/SQLITE|\/Users|table|\.ts/);
    const id = /error id ([0-9a-f]{8})/.exec(body.error)?.[1];
    expect(id).toBeDefined();
    expect(spy.mock.calls[0][0]).toBe(`[error ${id}]`);
    expect(spy.mock.calls[0][1]).toBe(secret);
  });

  it("handles non-Error throwables the same way", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const body = (await fail("boom: /etc/passwd").json()) as { error: string };
    expect(body.error).not.toContain("passwd");
  });

  it("keeps validation and public errors readable", async () => {
    const parsed = z.object({ n: z.number() }).safeParse({ n: "x" });
    const zod = fail(parsed.error);
    expect(zod.status).toBe(422);
    expect(((await zod.json()) as { error: string }).error).toContain("n:");
    const pub = fail(new PublicError("Legacy .xls is not supported.", 400));
    expect(pub.status).toBe(400);
    expect(((await pub.json()) as { error: string }).error).toBe("Legacy .xls is not supported.");
  });
});
