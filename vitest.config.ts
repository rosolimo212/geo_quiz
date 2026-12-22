import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@geo/shared': path.resolve(__dirname, 'packages/shared/src/index.ts'),
      '@geo/content': path.resolve(__dirname, 'packages/content/src/index.ts'),
      '@geo/api': path.resolve(__dirname, 'apps/api/src'),
    },
  },
  test: {
    pool: 'threads',
    include: [
      'packages/**/test/**/*.test.ts',
      'apps/**/src/**/*.test.{ts,tsx}',
      'apps/**/test/**/*.test.{ts,tsx}',
    ],
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
    environment: 'node',
  },
});
