import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 600_000,
    pool: 'forks',
    hookTimeout: 60_000,
  },
});
