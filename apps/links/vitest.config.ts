import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Playwright owns e2e/ and the *.lh.ts runs; Vitest runs only the unit tests next to the code.
    include: ['lib/**/*.test.ts', 'lighthouse/**/*.test.ts'],
  },
});
