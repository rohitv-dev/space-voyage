import { configDefaults, defineConfig } from 'vitest/config';

// Left out of `npm run test:quick`: the files that fly long ways or make very many cells.
const SLOW = ['lights', 'lightsPace', 'voyagePace', 'voyageLooking', 'search', 'realStars', 'realGalaxies', 'imaginedHoles', 'moving', 'jump',
  'galaxy', 'neutronStars', 'neighbours'].map((name) => `tests/${name}.test.ts`);

export default defineConfig(({ mode }) => ({
  base: './', // so the site works from any folder, such as /space-voyage/
  build: { target: 'esnext', chunkSizeWarningLimit: 1500 },
  test: {
    exclude: [...configDefaults.exclude, '.claude/**', 'captures/**', ...(mode === 'quick' ? SLOW : [])], // other copies of the project
    testTimeout: 120000, hookTimeout: 120000, // a busy machine must not fail the tests
  },
  server: { port: 5173, strictPort: true },
}));
