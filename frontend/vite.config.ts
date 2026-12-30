import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const proxy = { '/api': 'http://localhost:4000', '/uploads': 'http://localhost:4000' };

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy },
  build: {
    rollupOptions: {
      output: {
        manualChunks: (id: string) =>
          /node_modules[\\/](recharts|d3-)/.test(id) ? 'charts' : /node_modules[\\/](framer-motion|motion-)/.test(id) ? 'motion' : undefined,
      },
    },
  },
});
