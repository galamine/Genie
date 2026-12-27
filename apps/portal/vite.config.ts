import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Served by the API project. assetsInlineLimit 0: the content security policy does not allow data: URLs.
  build: { outDir: '../api/public', emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
  server: { port: 5174, proxy: { '/api': process.env.GENIE_API_URL ?? 'http://localhost:3000' } },
});
