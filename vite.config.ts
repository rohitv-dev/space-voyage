import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // so the site works from any folder, such as /space-voyage/
  build: { target: 'esnext', chunkSizeWarningLimit: 1500 },
  server: { port: 5173, strictPort: true },
});
