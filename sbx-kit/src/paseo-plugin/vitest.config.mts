import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["client/**/__tests__/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["client/**/*.ts"],
      exclude: ["**/__tests__/**"],
      reporter: ["text"],
    },
  },
});
