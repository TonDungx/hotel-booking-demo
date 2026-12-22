import { defineConfig } from "vitest/config";

const base = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:demo@127.0.0.1:55432/hotel_test";

export default defineConfig({
  resolve: { alias: { "@": import.meta.dirname } },
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    globalSetup: "tests/setup.ts",
    env: { DATABASE_URL: base, TZ: "UTC" },
  },
});
