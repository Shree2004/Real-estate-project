import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The API (apps/api) runs beside the site: `npm run dev` starts both.
// It must hear the site's own address, or it takes a form for one sent from elsewhere: changeOrigin stays off.
const proxy = { '/api': { target: process.env.API ?? 'http://127.0.0.1:4100', changeOrigin: false } };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  preview: { proxy },
  server: {
    port: 5173,
    // Project subdomains in dev: aravali-crest.localhost:5173
    allowedHosts: ['.localhost'],
    proxy,
  },
});
