import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Project subdomains in dev: aravali-crest.localhost:5173
    allowedHosts: ['.localhost'],
  },
});
