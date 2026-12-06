import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Ships the root ASSET_CREDITS.md next to index.html (linked from Settings). */
function credits(): Plugin {
  const file = resolve(__dirname, 'ASSET_CREDITS.md');
  return {
    name: 'asset-credits',
    configureServer(server) {
      server.middlewares.use('/ASSET_CREDITS.md', (_req, res) => {
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'ASSET_CREDITS.md', source: readFileSync(file) });
    },
  };
}

// Relative base so the build works on GitHub Pages sub-paths and itch.io iframes.
// Only index.html is built; inspector.html is a dev-server-only debug page.
export default defineConfig({
  base: './',
  plugins: [credits()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        // keep three.js in its own long-cacheable chunk
        advancedChunks: { groups: [{ name: 'three', test: /node_modules[\\/]three/ }] },
      },
    },
  },
});
