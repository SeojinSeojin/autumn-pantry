import { defineConfig } from 'vite';

// Relative base so the build works on GitHub Pages sub-paths and itch.io iframes.
// Only index.html is built; inspector.html is a dev-server-only debug page.
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
});
