import { resolve } from 'node:path';

import { defineConfig } from 'electron-vite';
import solid from 'vite-plugin-solid';

const root = import.meta.dirname;
const alias = {
  '@': resolve(root, 'src'),
  '@assets': resolve(root, 'assets'),
};

export default defineConfig({
  main: {
    resolve: { alias },
    build: {
      outDir: 'dist/main',
      license: { fileName: 'licences.md' },
      minify: true,
      // What package.json calls a dependency is shipped beside the code instead:
      // the tag library, which is large, rarely needed and LGPL.
      lib: { entry: 'src/shell/main.ts', formats: ['es'] },
      rolldownOptions: {
        output: {
          // Keep trayTemplate.png and trayTemplate@2x.png unhashed beside each
          // other so Electron's nativeImage.createFromPath loads both 1x & 2x.
          assetFileNames: (asset) =>
            asset.names.some((name) => name.startsWith('trayTemplate'))
              ? 'chunks/[name][extname]'
              : 'chunks/[name]-[hash][extname]',
        },
      },
    },
  },
  preload: {
    resolve: { alias },
    build: {
      outDir: 'dist/preload',
      minify: true,
      externalizeDeps: false,
      rolldownOptions: {
        input: {
          ui: 'src/shell/preload.ts',
        },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: 'src/ui',
    resolve: { alias },
    plugins: [
      solid(),
      {
        // Only the development server is talked to over a socket.
        name: 'no-socket-when-built',
        apply: 'build',
        transformIndexHtml: (html) => html.replace(' ws://localhost:*', ''),
      },
    ],
    build: {
      outDir: 'dist/ui',
      minify: true,
      // Its CSS minifier folds `animation-timeline` into `animation`, which
      // Chromium then throws away, and nothing moves with scrolling.
      cssMinify: false,
      license: { fileName: 'licences.md' },
      rolldownOptions: { input: 'src/ui/index.html' },
    },
  },
});
