/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** The files Vite knows as fonts: the plate's digits are an `.otf`, the two text faces are `.woff2`. */
const FONT = /\.(?:otf|woff2?|ttf)$/i;

// Tauri expects a fixed dev port and does not want the dev server to clear the terminal.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: {
    // Vite inlines every asset under 4,096 bytes as a `data:` URL, which the content security policy
    // (`default-src 'self'`, and fonts fall back to it) refuses for a font: the release build would draw the
    // plate's counter in a fallback face. A font is always a file; anything else keeps the default (`undefined`).
    assetsInlineLimit: (filePath) => (FONT.test(filePath) ? false : undefined),
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"],
  },
});
