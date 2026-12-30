import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The API (apps/api) runs beside the site: `npm run dev` starts both.
// It must hear the site's own address, or it takes a form for one sent from elsewhere: changeOrigin stays off.
const proxy = { '/api': { target: process.env.API ?? 'http://127.0.0.1:4100', changeOrigin: false } };

/**
 * The panel's own page (vercel.json sends /admin there): the same code, but it can be put on a phone's
 * home screen, without which an iPhone shows no alerts, and it doesn't fetch what only buyers need.
 */
const adminPage = (): Plugin => ({
  name: 'admin-page',
  apply: 'build',
  writeBundle: {
    order: 'post',
    handler({ dir }) {
      let html = readFileSync(join(dir!, 'index.html'), 'utf8');
      const swap = (what: RegExp, by: string) => {
        if (!what.test(html)) throw new Error(`admin.html: ${what} is no longer in index.html`);
        html = html.replace(what, by);
      };
      swap(/<title>[^<]*<\/title>/, '<title>Admin panel</title>');
      swap(/\s*<meta name="description"[^>]*>/, '');
      swap(/\s*<!-- The homes and prices[^>]*-->\s*<link rel="preload"[^>]*>/, '');
      swap(/(<meta name="theme-color" content=")[^"]*/, '$1#ffffff');
      swap(/(\s*)<\/head>/, '$1  <link rel="manifest" href="/admin.webmanifest" />$1  <link rel="apple-touch-icon" href="/icons/panel-180.png" />$1  <meta name="apple-mobile-web-app-title" content="Admin" />$1</head>');
      writeFileSync(join(dir!, 'admin.html'), html);
    },
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), adminPage()],
  preview: { proxy },
  server: {
    port: 5173,
    // Project subdomains in dev: king-heights.localhost:5173
    allowedHosts: ['.localhost'],
    proxy,
  },
});
