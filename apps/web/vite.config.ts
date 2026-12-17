import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, fileURLToPath(new URL("../..", import.meta.url)), ""), ...process.env };
  return {
    plugins: [react()],
    server: {
      port: Number(env.WEB_PORT ?? 5310),
      strictPort: true,
      proxy: { "/api": `http://localhost:${env.API_PORT ?? 3310}` },
    },
  };
});
