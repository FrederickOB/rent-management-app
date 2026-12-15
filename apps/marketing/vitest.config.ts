import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Playwright owns e2e/; Vitest runs the unit tests next to the code.
    include: ['lib/**/*.test.ts', 'content/**/*.test.ts'],
  },
});
