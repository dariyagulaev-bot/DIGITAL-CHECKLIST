import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  build: mode === 'demo' ? { outDir: 'dist-demo', assetsInlineLimit: 1e9, cssCodeSplit: false, rollupOptions: { output: { codeSplitting: false } }, chunkSizeWarningLimit: 9999 } : { outDir: 'dist', chunkSizeWarningLimit: 1500 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
}));
