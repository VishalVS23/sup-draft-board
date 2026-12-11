import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// base: './' makes the built site work from any folder, including GitHub Pages
// (https://<you>.github.io/<repo>/) without extra setup.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 2000 }, // ExcelJS is big; that's fine for this app
  test: { environment: 'node' },
});
