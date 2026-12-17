import { defineConfig } from "@playwright/test";

const e2eApiPort = process.env.E2E_API_PORT ?? "3390";
const e2eWebPort = process.env.E2E_WEB_PORT ?? "5390";

export default defineConfig({
  testDir: "e2e",
  use: {
    baseURL: `http://localhost:${e2eWebPort}`,
    ...(process.platform === "win32" ? { channel: "msedge" } : {}),
    screenshot: "on",
  },
  webServer: [
    {
      command: "pnpm --filter api exec tsx src/server.ts",
      port: Number(e2eApiPort),
      env: { API_PORT: e2eApiPort, DATABASE_URL: "memory://" },
      reuseExistingServer: false,
    },
    {
      command: "pnpm exec vite",
      port: Number(e2eWebPort),
      env: { WEB_PORT: e2eWebPort, API_PORT: e2eApiPort },
      reuseExistingServer: false,
    },
  ],
});
