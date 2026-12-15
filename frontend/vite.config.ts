import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pdfRoot = new URL('./node_modules/pdfjs-dist/', import.meta.url);
const foliateRoot = new URL('./node_modules/foliate-js/', import.meta.url);
const readerFiles = new Map<string, URL>([
  ['build/pdf.worker.mjs', new URL('build/pdf.worker.mjs', pdfRoot)],
  ['LICENSE', new URL('LICENSE', pdfRoot)],
  ['foliate-LICENSE', new URL('LICENSE', foliateRoot)],
  ['zip-LICENSE', new URL('./licenses/zip-LICENSE', import.meta.url)],
  ['fflate-LICENSE', new URL('./licenses/fflate-LICENSE', import.meta.url)],
]);
for (const directory of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  for (const name of readdirSync(fileURLToPath(new URL(directory, pdfRoot)))) {
    const path = `${directory}/${name}`;
    readerFiles.set(path, new URL(path, pdfRoot));
  }
}
const readerPrefix = '/assets/book-reader-6.5.438/';

export default defineConfig({
  plugins: [react(), {
    name: 'local-book-reader-assets',
    resolveId(id, importer) {
      if (id === './pdf.js' && importer?.replaceAll('\\', '/').endsWith('/foliate-js/view.js')) return '\0epub-only-pdf';
    },
    load(id) {
      if (id === '\0epub-only-pdf') return 'export function makePDF() { throw new Error("Use the separate PDF reader"); }';
    },
    configureServer(server) {
      server.middlewares.use(readerPrefix.slice(0, -1), (req, res, next) => {
        const file = readerFiles.get((req.url || '').split('?')[0].slice(1));
        if (!file) return next();
        res.setHeader('Content-Type', file.pathname.endsWith('.mjs') ? 'text/javascript' :
          file.pathname.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const [name, file] of readerFiles) {
        this.emitFile({ type: 'asset', fileName: readerPrefix.slice(1) + name, source: readFileSync(file) });
      }
    },
  }],
  server: {
    host: '127.0.0.1', port: 5173, strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:15001', changeOrigin: false } },
  },
});
