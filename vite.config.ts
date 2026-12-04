import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

// The shell's interface: a single-page app served from app://shell, routed with TanStack
// Router's file-based routes and hash history.
export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [
    tanstackRouter({
      target: 'react',
      routesDirectory: path.resolve('src/renderer/routes'),
      generatedRouteTree: path.resolve('src/renderer/routeTree.gen.ts'),
      autoCodeSplitting: false,
    }),
    react(),
  ],
  build: {
    outDir: path.resolve('out/renderer'),
    emptyOutDir: true,
    target: 'chrome150',
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 900,
  },
});
