import { defineConfig } from 'vite';
const api = Number(process.env.API_PORT ?? 8787);
export default defineConfig({
  base: './',
  server: { proxy: { '/api': `http://127.0.0.1:${api}` } },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
