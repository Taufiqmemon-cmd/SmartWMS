import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
      '@/': resolve(__dirname, './src/'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    root: './',
    include: ['**/*.spec.ts', '**/*.spec.tsx'],
    setupFiles: ['./test/setup.ts'],
  },
});
