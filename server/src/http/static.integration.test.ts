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

describe('shutting down', () => {
  it('closes promptly even with screens still connected', async () => {
    const { io: connect } = await import('socket.io-client');
    const http = await import('node:http');
    await app.fastify.listen({ host: '127.0.0.1', port: 0 });
    const addr = app.fastify.server.address();
    if (!addr || typeof addr === 'string') throw new Error('no port');
    const url = `http://127.0.0.1:${addr.port}`;

    // A connected screen and an idle keep-alive HTTP connection, as browsers leave them.
    const screen = connect(url, { transports: ['websocket'], reconnection: false });
    // Browsers start on HTTP long-polling; a pending poll must not hold up shutdown.
    const poller = connect(url, { transports: ['polling'], reconnection: false });
    await Promise.all(
      [screen, poller].map((s) => new Promise<void>((resolve) => s.on('connect', () => resolve()))),
    );
    const agent = new http.Agent({ keepAlive: true });
    await new Promise<void>((resolve) =>
      http.get(`${url}/api/health`, { agent }, (res) => res.resume().on('end', () => resolve())),
    );

    const started = Date.now();
    await app.close();
    expect(Date.now() - started).toBeLessThan(2_000);
    screen.disconnect();
    poller.disconnect();
    agent.destroy();
    // afterEach closes again; make that a no-op on a fresh app.
    app = await createApp({ dbPath: join(dir, 's2.db') });
  });
});
