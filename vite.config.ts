import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    // three.js alone is ~500 kB minified; it is split out so app code stays small and cacheable.
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        recorrido: resolve(__dirname, 'recorrido.html'),
      },
      output: {
        manualChunks: { three: ['three'] },
      },
    },
  },
});
