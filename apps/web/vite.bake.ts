import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * Dev-only helper for the hero bake page (/dev/bake-hero).
 * - GET  /__bake/src/<path>   serves raw source photos from apps/web/.asset-src (git-ignored)
 * - POST /__bake/save?file=x  writes a baked layer to apps/web/public/assets/hero/x
 * Never part of a production build.
 */
export function bakePlugin(): Plugin {
  const root = __dirname;
  const srcDir = path.join(root, '.asset-src');
  const outDir = path.join(root, 'public/assets/hero');

  return {
    name: 're-bake',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__bake/src', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '');
        const file = path.resolve(srcDir, rel);
        if (!file.startsWith(srcDir + path.sep) || !fs.existsSync(file)) return next();
        res.setHeader('Content-Type', file.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream');
        fs.createReadStream(file).pipe(res);
      });

      server.middlewares.use('/__bake/save', (req, res) => {
        const name = new URL(req.url ?? '', 'http://x').searchParams.get('file') ?? '';
        if (req.method !== 'POST' || !/^[a-z0-9_]+\.(webp|json)$/.test(name)) {
          res.statusCode = 400;
          return res.end('bad request');
        }
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          fs.mkdirSync(outDir, { recursive: true });
          fs.writeFileSync(path.join(outDir, name), Buffer.concat(chunks));
          res.end('ok');
        });
      });
    },
  };
}
