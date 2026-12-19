import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      'virtual:pwa-register': path.resolve(import.meta.dirname, 'src/test/virtualPwaRegisterStub.ts'),
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'worker/**/*.test.ts'],
    exclude: ['e2e/**', 'node_modules/**'],
  },
});
