import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  base: './', // so the site works from any folder, such as /space-voyage/
  build: { target: 'esnext', chunkSizeWarningLimit: 1500 },
  test: { exclude: [...configDefaults.exclude, '.claude/**', 'captures/**'] }, // other copies of the project
  server: { port: 5173, strictPort: true },
});
