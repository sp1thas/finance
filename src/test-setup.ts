/**
 * Tests never reach the network. Anything that calls fetch without stubbing it
 * (see mockOpenRouter in src/lib/__tests__/helpers.ts) fails loudly instead of
 * talking to OpenRouter. Assigned directly, not with vi.stubGlobal, so a test's
 * vi.unstubAllGlobals() restores this guard rather than the real fetch.
 */
globalThis.fetch = async (input: string | URL | Request) => {
  const url = input instanceof Request ? input.url : String(input);
  throw new Error(`Network access is disabled in tests (attempted ${url})`);
};
