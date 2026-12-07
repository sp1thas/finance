import { describe, expect, it } from "vitest";
import { DEFAULT_APP_NAME, DEFAULT_APP_URL, openRouterHeaders } from "@/lib/ai/headers";

describe("OpenRouter attribution headers", () => {
  it("sends the modern title header and the legacy one", () => {
    const headers = openRouterHeaders({ apiKey: "sk-or-test", appName: "Ledgerlens" });
    expect(headers.Authorization).toBe("Bearer sk-or-test");
    expect(headers["X-OpenRouter-Title"]).toBe("Ledgerlens");
    expect(headers["X-Title"]).toBe("Ledgerlens");
    expect(headers["HTTP-Referer"]).toBe(DEFAULT_APP_URL);
  });

  it("uses a custom app name", () => {
    const headers = openRouterHeaders({ apiKey: "k", appName: "Household Ledger" });
    expect(headers["X-OpenRouter-Title"]).toBe("Household Ledger");
    expect(headers["X-Title"]).toBe("Household Ledger");
  });

  it("falls back to the default name when blank", () => {
    const headers = openRouterHeaders({ apiKey: "k", appName: "   " });
    expect(headers["X-OpenRouter-Title"]).toBe(DEFAULT_APP_NAME);
  });

  it("always identifies an app with a referer", () => {
    const headers = openRouterHeaders({ apiKey: "k" });
    expect(headers["HTTP-Referer"]).toBeTruthy();
    expect(headers["X-OpenRouter-Title"]).toBeTruthy();
  });
});
