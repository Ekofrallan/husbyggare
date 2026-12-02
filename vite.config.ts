import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // /api går till husservern (Docker-containern) så att utvecklingsläget ser samma sparade hus
  server: { port: 5173, proxy: { '/api': 'http://localhost:3002' } },
});
