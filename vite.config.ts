import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));
const edition = process.env.JOY_EDITION === "pioneer" ? "pioneer" : "classic";
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  cacheDir: `node_modules/.vite-${edition}`,
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
      "@joy/ai":
        edition === "pioneer"
          ? path.resolve(root, "src/pioneer/ai/index.tsx")
          : path.resolve(root, "src/ai/stub.tsx"),
      "@joy/dict-en-gb": path.resolve(root, "node_modules/dictionary-en-gb"),
      "@joy/dict-en": path.resolve(root, "node_modules/dictionary-en"),
    },
  },
  define: {
    "import.meta.env.VITE_JOY_EDITION": JSON.stringify(edition),
    "import.meta.env.VITE_JOY_SIGNED_UPDATES": JSON.stringify(
      process.env.JOY_SIGNED_UPDATES === "1",
    ),
  },
  // Harper finds its WebAssembly file beside its own module, so it must stay in one piece.
  optimizeDeps: { exclude: ["harper.js"] },
  worker: { format: "es" },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "pioneer/**/*.test.ts"],
  },
});
