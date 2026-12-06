import { defineConfig } from 'vite';

// base './' damit der Build unter jedem Pfad läuft (GitHub Pages, Unterordner, nginx)
export default defineConfig({
  base: './',
  optimizeDeps: { exclude: ['manifold-3d'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 }
});
