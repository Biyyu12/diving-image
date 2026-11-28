import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ['@mediapipe/tasks-vision'],
  },
  build: {
    target: 'es2020',
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 750,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('@mediapipe/tasks-vision')) return 'mediapipe';
          if (id.includes('node_modules/three/')) return 'three-core';
          if (id.includes('@react-three') || id.includes('troika-')) return 'r3f-vendor';
          if (id.includes('lucide-react')) return 'icons';
        },
      },
    },
  },
});
