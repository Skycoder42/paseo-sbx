import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: [
      "server/**/__tests__/**/*.test.ts",
      "shared/**/__tests__/**/*.test.ts",
      "client/**/__tests__/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      include: ["server/**/*.ts", "shared/**/*.ts", "client/bridge.ts"],
      exclude: ["**/__tests__/**"],
      reporter: ["text", "html"],
    },
  },
});
