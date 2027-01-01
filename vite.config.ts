import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset paths work both at a domain root and under /event-horizon-web/ on Pages.
  base: './',
  build: { target: 'es2022' },
  test: { include: ['src/__tests__/**/*.test.ts'] },
});
