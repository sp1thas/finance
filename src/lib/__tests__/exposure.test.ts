import { describe, expect, it } from "vitest";
import { isLoopbackHost } from "../exposure";

describe("isLoopbackHost", () => {
  it.each([
    "localhost",
    "localhost:3000",
    "LOCALHOST:3000",
    "app.localhost:3000",
    "127.0.0.1",
    "127.0.0.1:3000",
    "127.1.2.3:8080",
    "[::1]",
    "[::1]:3000",
    null,
    undefined,
    "",
  ])("treats %s as loopback", (host) => {
    expect(isLoopbackHost(host)).toBe(true);
  });

  it.each([
    "192.168.1.20:3000",
    "10.0.0.5",
    "0.0.0.0:3000",
    "ledger.example.com",
    "localhost.evil.com",
    "127.0.0.1.evil.com",
    "[2001:db8::1]:3000",
  ])("treats %s as exposed", (host) => {
    expect(isLoopbackHost(host)).toBe(false);
  });
});
