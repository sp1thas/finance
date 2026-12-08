import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    setupFiles: ["src/test-setup.ts"],
    coverage: {
      provider: "v8",
      // Server-side code: the library, route handlers, the auth proxy and the database layer.
      // React pages and components are not unit tested and stay out of the figure.
      include: ["src/lib/**/*.ts", "src/app/api/**/*.ts", "src/proxy.ts", "src/db/**/*.ts"],
      exclude: ["src/**/__tests__/**", "src/**/*.test.ts"],
      reporter: ["text-summary", "text", "html"],
      // CI fails below these. Set a few points under the measured coverage when the gate was added
      // (statements 87.6, branches 78.0, functions 86.9, lines 89.6); raise them as coverage grows.
      thresholds: {
        statements: 84,
        branches: 74,
        functions: 83,
        lines: 86,
      },
    },
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
