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
      externalizeDeps: false,
      lib: { entry: 'src/shell/main.ts', formats: ['es'] },
    },
  },
  preload: {
    resolve: { alias },
    build: {
      outDir: 'dist/preload',
      externalizeDeps: false,
      rolldownOptions: {
        input: {
          ui: 'src/shell/preload.ts',
          youtube: 'src/youtube/preload.ts',
          'sign-in': 'src/youtube/sign-in-preload.ts',
        },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: 'src/ui',
    resolve: { alias },
    plugins: [solid()],
    build: {
      outDir: 'dist/ui',
      license: { fileName: 'licences.md' },
      rolldownOptions: { input: 'src/ui/index.html' },
    },
  },
});
