import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp, type App } from '../app.js';

let dir: string;
let web: string;
let app: App;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'kendo-static-'));
  web = join(dir, 'web');
  mkdirSync(join(web, 'assets'), { recursive: true });
  writeFileSync(join(web, 'index.html'), '<!doctype html><title>app</title>');
  writeFileSync(join(web, 'assets', 'old.js'), 'console.log(1)');
  app = await createApp({ dbPath: join(dir, 's.db'), webDistDir: web });
});

afterEach(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('serving the web app', () => {
  it('serves the app shell for every screen route, uncached', async () => {
    for (const url of ['/', '/admin', '/court/3/operator', '/court/12/display']) {
      const r = await app.fastify.inject({ url });
      expect(r.statusCode, url).toBe(200);
      expect(r.body, url).toContain('<title>app</title>');
      expect(r.headers['cache-control'], url).toBe('no-cache');
    }
  });

  it('serves assets added after startup (a rebuilt web app)', async () => {
    writeFileSync(join(web, 'assets', 'new-build.js'), 'console.log(2)');
    const r = await app.fastify.inject({ url: '/assets/new-build.js' });
    expect(r.statusCode).toBe(200);
    expect(r.body).toBe('console.log(2)');
  });

  it('returns JSON 404s for unknown API paths and missing files', async () => {
    for (const url of ['/api/nope', '/assets/missing.js', '/court/1/elsewhere']) {
      const r = await app.fastify.inject({ url });
      expect(r.statusCode, url).toBe(404);
      expect(r.json(), url).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    }
  });
});
