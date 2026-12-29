import { resolve } from 'node:path';

import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';

/** The demo, in a browser: `pnpm demo`. */
const source = resolve(import.meta.dirname, '..');

export default defineConfig({
  root: import.meta.dirname,
  resolve: { alias: { '@': source } },
  plugins: [solid()],
  server: { port: 5199, strictPort: true },
});
