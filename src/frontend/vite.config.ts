/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// Only VITE_-prefixed variables reach the browser bundle, and they must be non-secret.
// AGENT_PROXY_TARGET is read here (Node side) to proxy /api/v1 during local development.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.AGENT_PROXY_TARGET || "http://localhost:8000";
  return {
    plugins: [react()],
    server: {
      port: 5173,
      // The contract schemas and fixtures live in src/contracts, outside this package.
      fs: { allow: [resolve(import.meta.dirname, "..")] },
      proxy: { "/api/v1": { target, changeOrigin: false } },
    },
    build: { sourcemap: false },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: ["./vitest.setup.ts"],
      css: false,
    },
  };
});
