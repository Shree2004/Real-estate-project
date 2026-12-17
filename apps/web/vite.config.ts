import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { bakePlugin } from './vite.bake';

export default defineConfig({
  plugins: [react(), tailwindcss(), bakePlugin()],
  server: {
    port: 5173,
    // Project subdomains in dev: aravali-crest.localhost:5173
    allowedHosts: ['.localhost'],
  },
});
