import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

/** Files the PDF reader (src/lib/scan.ts) asks for by name: scan decoders, and fonts a PDF does not carry. */
function pdfFiles(): Plugin {
  const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  const names = [
    ...readdirSync(join(root, 'wasm')).filter((f) => f.endsWith('_nowasm_fallback.js')).map((f) => `wasm/${f}`),
    ...['standard_fonts', 'cmaps'].flatMap((dir) => readdirSync(join(root, dir)).map((f) => `${dir}/${f}`)),
  ];
  return {
    name: 'pdf-files',
    generateBundle() { for (const name of names) this.emitFile({ type: 'asset', fileName: `pdf/${name}`, source: readFileSync(join(root, name)) }); },
    configureServer(server) {
      server.middlewares.use('/pdf', (req, res, next) => {
        const name = (req.url ?? '').split('?')[0].slice(1);
        if (!names.includes(name)) return next();
        if (name.endsWith('.js')) res.setHeader('content-type', 'text/javascript');
        res.end(readFileSync(join(root, name)));
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pdfFiles()],
  worker: { format: 'es' },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Served by the API project. assetsInlineLimit 0: the content security policy does not allow data: URLs.
  build: { outDir: '../api/public', emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
  server: { port: 5174, proxy: { '/api': process.env.GENIE_API_URL ?? 'http://localhost:3000' } },
});
