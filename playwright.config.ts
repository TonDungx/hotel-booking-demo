import { defineConfig } from "@playwright/test";

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:demo@127.0.0.1:55432/hotel_test";

// Runs against the production build: `npm run build` first.
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/setup.ts",
  workers: 1,
  reporter: "list",
  // PW_CHANNEL=chrome uses the installed Chrome instead of `npx playwright install chromium`.
  use: { channel: process.env.PW_CHANNEL, baseURL: "http://localhost:3101", trace: "retain-on-failure" },
  webServer: {
    command: "node node_modules/next/dist/bin/next start -p 3101",
    url: "http://localhost:3101/robots.txt",
    reuseExistingServer: false,
    env: { DATABASE_URL, ALLOW_SIMULATED: "1", SESSION_SECRET: "e2e-secret", CRON_SECRET: "e2e-cron", APP_URL: "http://localhost:3101",
      STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "", RESEND_API_KEY: "", NEXT_PUBLIC_SUPABASE_URL: "" },
  },
});
