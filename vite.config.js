import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import vercelDev from "./vite-plugin-vercel-dev.js";

export default defineConfig({
  // vercelDev serves /api and runs middleware.js inside this same dev server,
  // so `npm run dev` is the whole app on one port with nothing to log into or
  // link first. It is a dev only plugin: on Vercel the real platform does this.
  plugins: [react(), tailwindcss(), vercelDev()],
});
