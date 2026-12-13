// Serving the built web client: files, app routes, caching and path safety.

import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/server/config.ts';
import { startServer, type RunningServer } from '../src/server/server.ts';

let server: RunningServer;
let base: string;

beforeAll(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sillyhead-client-'));
  await mkdir(join(dir, 'assets'));
  await writeFile(join(dir, 'index.html'), '<!doctype html><title>Sillyhead</title>');
  await writeFile(join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
  await writeFile(join(dir, 'manifest.webmanifest'), '{}');
  server = await startServer({ ...DEFAULT_CONFIG, port: 0, host: '127.0.0.1', clientDir: dir });
  base = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  await server.close();
});

/** fetch() tidies up "..", so use a raw request to send the path exactly as written. */
function rawGet(path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port: server.port, path }, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    })
      .on('error', reject)
      .end();
  });
}

describe('static client files', () => {
  it('serves index.html at / and for app routes like /room/QXBT', async () => {
    for (const path of ['/', '/room/QXBT']) {
      const res = await fetch(base + path);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toMatch(/text\/html/);
      expect(res.headers.get('cache-control')).toBe('no-cache');
      expect(await res.text()).toMatch(/Sillyhead/);
    }
  });

  it('serves hashed assets with long caching and the right type', async () => {
    const res = await fetch(`${base}/assets/app-abc123.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/javascript/);
    expect(res.headers.get('cache-control')).toMatch(/immutable/);
    const manifest = await fetch(`${base}/manifest.webmanifest`);
    expect(manifest.headers.get('content-type')).toBe('application/manifest+json');
  });

  it('gives 404 for missing files and refuses to leave the client folder', async () => {
    expect((await fetch(`${base}/assets/nope.js`)).status).toBe(404);
    // The URL parser resolves plain and %2e "..", so these just get the app page.
    for (const path of ['/../../../etc/passwd', '/assets/%2e%2e/%2e%2e/%2e%2e/etc/passwd']) {
      expect((await rawGet(path)).body).not.toMatch(/root:/);
    }
    // An encoded slash survives the parser and only becomes ".." after
    // decoding: the folder check has to catch this one.
    const sneaky = await rawGet('/..%2f..%2f..%2f..%2f..%2f..%2fetc%2fdebconf.conf');
    expect(sneaky.status).toBe(404);
  });

  it('refuses methods other than GET and HEAD', async () => {
    expect((await fetch(base, { method: 'POST' })).status).toBe(405);
  });
});
