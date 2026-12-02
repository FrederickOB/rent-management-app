import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Synthesising both environments' stacks and running cdk-nag over them takes a few seconds.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
