import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const panelPort = Number(process.env.PANEL_PORT ?? 3000);

export default defineConfig({
  root: 'web',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    // In development Vite serves the UI and forwards API calls to the panel backend.
    proxy: {
      '/api': `http://127.0.0.1:${panelPort}`,
    },
  },
});
