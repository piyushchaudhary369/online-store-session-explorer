import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Vite development configuration.
 *
 * Proxies `/api/*` and `/health` requests from the frontend dev server
 * (`http://127.0.0.1:5173`) directly to the FastAPI backend (`http://127.0.0.1:8000`)
 * so the browser works seamlessly under a single origin without CORS friction.
 */
export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/health": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
});
