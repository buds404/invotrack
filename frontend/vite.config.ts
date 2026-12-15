import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The production build is written into the Python package, which serves it.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "../src/invotrack/web/static/app",
    emptyOutDir: true,
    sourcemap: false,
    // Never inline fonts or images as data: URLs. The app's Content-Security-Policy only
    // allows files served from its own origin, so inlined assets would be blocked.
    assetsInlineLimit: 0,
  },
  server: {
    // `npm run dev` talks to the API started with `invotrack serve`.
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
  },
});
