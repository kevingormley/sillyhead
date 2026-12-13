// Serves the built browser client (from `npm run build`) over plain HTTP, so
// one Node process and one port handle both the web page and the game.
//
// Paths without a file extension get index.html, so a shared link like
// /room/QXBT opens the app, which then reads the code from the address.

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

export function staticHandler(root: string) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' }).end();
      return;
    }

    let path: string;
    try {
      path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }

    // A path with an extension is a file; anything else is a page of the app.
    let file = extname(path) ? path : '/index.html';
    if (path === '/') file = '/index.html';

    // normalize() resolves any "..", and the prefix check makes sure the
    // result is still inside the client folder, so nobody can ask for
    // /../../etc/passwd.
    const full = normalize(join(root, file));
    if (!full.startsWith(root.endsWith(sep) ? root : root + sep)) {
      res.writeHead(404).end();
      return;
    }

    const info = await stat(full).catch(() => null);
    if (!info?.isFile()) {
      if (file === '/index.html') {
        res.writeHead(200, { 'content-type': TYPES['.txt'] });
        res.end('Sillyhead server. The web client is not built yet: run `npm run build`. Clients connect to /ws.\n');
      } else {
        res.writeHead(404, { 'content-type': TYPES['.txt'] }).end('Not found\n');
      }
      return;
    }

    // Vite puts a content hash in every file name under /assets/, so those
    // can be cached forever. Everything else (index.html, the service
    // worker, the manifest) must be checked again each time.
    const cache = file.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, {
      'content-type': TYPES[extname(full)] ?? 'application/octet-stream',
      'content-length': info.size,
      'cache-control': cache,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(full).pipe(res);
  };
}
