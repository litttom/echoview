import { defineConfig } from 'vite';

// Relative base: the same build works at the site root and under /preview/
// on GitHub Pages (single page, no client-side routes).
export default defineConfig({
  base: './',
  // Three.js's WebGL renderer alone is ~500 kB minified (~130 kB gzip); allow it in one chunk.
  build: { outDir: 'dist', target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 800 },
  preview: { port: 4173, strictPort: true },
});
