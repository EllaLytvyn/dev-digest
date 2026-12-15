import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // Contracts are read-only from the server's vendored copy. Only this alias:
      // aliasing `zod` too would hand the shared schemas (written for Zod 3) Zod 4.
      '@devdigest/shared': path.resolve(__dirname, '../server/src/vendor/shared/index.ts'),
    },
  },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
