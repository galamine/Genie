import { crx } from '@crxjs/vite-plugin';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import manifest from './manifest.config.ts';

export default defineConfig({
  plugins: [preact(), crx({ manifest })],
  define: {
    // Default API base URL; can be overridden in the panel's settings. Set at build time:
    //   GENIE_API_URL=http://localhost:3000 npm run build   (local API)
    __GENIE_API_URL__: JSON.stringify(process.env.GENIE_API_URL || 'https://genie-extention-api.vercel.app'),
  },
  server: { port: 5173, strictPort: true, hmr: { port: 5173 } },
});
