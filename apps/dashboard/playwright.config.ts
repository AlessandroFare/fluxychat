import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000";
const isCi = Boolean(process.env.CI);

const e2eEnv = {
  ...process.env,
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "",
  CLERK_SECRET_KEY: "",
  NEXT_PUBLIC_FLUXY_E2E_SELF_HOST: "1",
  FLUXY_E2E_SELF_HOST: "1",
  NEXT_PUBLIC_FLUXYCHAT_WORKER_URL:
    process.env.NEXT_PUBLIC_FLUXYCHAT_WORKER_URL ?? "http://127.0.0.1:8787",
  NEXT_PUBLIC_FLUXYCHAT_CLOUD_URL:
    process.env.NEXT_PUBLIC_FLUXYCHAT_WORKER_URL ?? "http://127.0.0.1:8787",
  PORT: "3000",
};

export default defineConfig({
  testDir: "./e2e",
  // CI runs the smoke suite plus the public-page axe a11y suite (a11y.axe.spec.ts
  // needs only the dashboard webServer below, no extra services).
  // The admin axe suite (a11y.admin.integrated.spec.ts) needs E2E_ADMIN_JWT and
  // stays in the integrated config.
  testMatch: isCi ? ["**/*.smoke.spec.ts", "**/a11y.axe.spec.ts"] : undefined,
  testIgnore: ["**/deal-room-capture.spec.ts"],
  fullyParallel: false,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  workers: 1,
  timeout: 120_000,
  reporter: isCi ? [["github"], ["list"]] : [["list"]],
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.PLAYWRIGHT_SKIP_WEBSERVER
    ? undefined
    : isCi
      ? {
          command: "pnpm build && pnpm exec next start -p 3000",
          url: baseURL,
          reuseExistingServer: false,
          timeout: 300_000,
          env: e2eEnv,
        }
      : {
          command: "pnpm dev",
          url: baseURL,
          reuseExistingServer: true,
          timeout: 180_000,
          env: e2eEnv,
        },
});
