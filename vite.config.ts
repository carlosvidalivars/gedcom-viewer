import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  // Use the packaged worker in Tauri, where worker-src is restricted to self.
  resolve: { alias: [{ find: /^maplibre-gl$/, replacement: 'maplibre-gl/dist/maplibre-gl-csp.js' }] },
  plugins: [tailwindcss(), svelte(), {
    // PDF.js requests these assets by their original names, including offline in Tauri.
    name: 'pdf-assets',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'pdfjs/LICENSE', source: readFileSync('node_modules/pdfjs-dist/LICENSE') });
      for (const dir of ['wasm', 'standard_fonts', 'cmaps', 'iccs']) {
        const path = `node_modules/pdfjs-dist/${dir}`;
        for (const name of readdirSync(path)) {
          this.emitFile({ type: 'asset', fileName: `pdfjs/${dir}/${name}`, source: readFileSync(`${path}/${name}`) });
        }
      }
    },
  }],
  server: { port: 1420, strictPort: true },
  worker: { format: 'es' },
  build: { target: 'es2022', assetsInlineLimit: 0 },
});
