import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': process.env.HURTZ_API_ORIGIN ?? 'http://localhost:3000',
      '/mcp': process.env.HURTZ_API_ORIGIN ?? 'http://localhost:3000',
      '/oauth': process.env.HURTZ_API_ORIGIN ?? 'http://localhost:3000',
      '/.well-known': process.env.HURTZ_API_ORIGIN ?? 'http://localhost:3000',
    },
  },
});
