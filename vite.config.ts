import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `base: './'` lets the static build be hosted anywhere (GitHub Pages, S3, nginx…).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 4000 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as never);
