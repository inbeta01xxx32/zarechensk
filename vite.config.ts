import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Two shapes of build.
 *
 * Normal (`npm run build`): the page is a small HTML file plus the models, textures and audio as
 * separate, cacheable files that the browser fetches in parallel and keeps out of the JavaScript heap.
 * This is what GitHub Pages serves.
 *
 * Single file (`SINGLE=1 npm run build`): everything, including 34 MB of models and textures, is
 * base64-inlined into one 30 MB `index.html`. That artifact is convenient to hand around, but the
 * browser has to parse all of it and hold it in memory, so it is not the default any more.
 */
const single = process.env.SINGLE === '1' || process.env.SINGLE === 'true';

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages serves a project site from /<repo>/ — keep asset URLs relative to it.
  base: '/zarechensk/',
  plugins: [react(), tailwindcss(), ...(single ? [viteSingleFile()] : [])],
  build: single ? {} : { assetsInlineLimit: 0, cssCodeSplit: false, chunkSizeWarningLimit: 4000 },
  server: { host: '0.0.0.0', allowedHosts: ['.e2b.app'] },
  preview: { host: '0.0.0.0', allowedHosts: ['.e2b.app'] },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
