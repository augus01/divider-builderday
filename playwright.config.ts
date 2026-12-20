import { execFileSync } from "node:child_process";
import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:4173";
const local = JSON.parse(execFileSync("supabase", ["status", "-o", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
const apiURL = new URL(local.API_URL);
if (!["localhost", "127.0.0.1"].includes(apiURL.hostname)) {
  throw new Error("Playwright requires a local Supabase stack.");
}
const key = local.PUBLISHABLE_KEY || local.ANON_KEY;
if (!key) throw new Error("Missing the local Supabase public API key.");

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  use: { baseURL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
    url: baseURL,
    env: { VITE_SUPABASE_URL: apiURL.href, VITE_SUPABASE_PUBLISHABLE_KEY: key },
  },
});
