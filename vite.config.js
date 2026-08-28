import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // `npm run dev:ui` serves the UI alone, where /api does not exist and every
    // call would 404 with no hint as to why. Forward it to `vercel dev` on 3000
    // so the UI-only server still works when both are running, and fails with a
    // connection error rather than a misleading 404 when it is not.
    proxy: {
      "/api": { target: "http://localhost:3000", changeOrigin: true },
    },
  },
});
