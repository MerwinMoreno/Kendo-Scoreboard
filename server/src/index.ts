import { createApp } from './app.js';
import { lanAddresses, loadConfig } from './config.js';
import { seedDemoIfEmpty } from './dev/demo-seed.js';

const config = loadConfig();
const app = await createApp({
  dbPath: config.dbPath,
  webDistDir: config.webDistDir,
  logger: true,
  adminPin: config.adminPin,
});

if (config.demo && seedDemoIfEmpty(app.db)) app.fastify.log.info('Seeded demo tournament');

try {
  await app.fastify.listen({ host: config.host, port: config.port });
} catch (e) {
  if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    console.error(
      [
        '',
        `Port ${config.port} is already in use, so the server cannot start.`,
        'Another Kendo Scoreboard server is probably still running (check other terminal windows',
        'and press Ctrl+C there). To use a different port instead, in PowerShell run:',
        '  $env:PORT=3001; npm start',
        '',
      ].join('\n'),
    );
    await app.close().catch(() => undefined);
    process.exit(1);
  }
  throw e;
}

const lan = config.host === '0.0.0.0' ? lanAddresses() : [config.host];
const lines = [
  '',
  'Kendo Scoreboard is running.',
  '',
  `On this laptop:  http://localhost:${config.port}`,
  '',
  ...(lan.length > 0
    ? [
        'On phones, tablets and displays (same Wi-Fi or network):',
        ...lan.flatMap((h) => {
          const base = `http://${h}:${config.port}`;
          return [
            `  Admin:     ${base}`,
            `  Operator:  ${base}/court/1/operator   (Court A = 1, Court B = 2, ...)`,
            `  Display:   ${base}/court/1/display`,
          ];
        }),
      ]
    : [
        'No network found: connect this laptop to Wi-Fi or a router so other devices can',
        'reach it, then restart the server to see their addresses.',
      ]),
  '',
  `Database: ${config.dbPath}`,
  config.adminPin
    ? 'Admin PIN: required (set by ADMIN_PIN)'
    : 'Admin PIN: not set (anyone on the network can edit)',
  '',
];
console.log(lines.join('\n'));

/**
 * Stop cleanly on Ctrl+C (or the window closing), but never hang: a stuck connection
 * must not leave an invisible server holding the port. Every score is already committed
 * to SQLite when it happens, so a forced exit loses nothing.
 */
const SHUTDOWN_TIMEOUT_MS = 5_000;
let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) {
    console.log('Stopping immediately.');
    process.exit(1);
  }
  shuttingDown = true;
  console.log(`\n${signal} received: stopping the server (press Ctrl+C again to force)…`);
  setTimeout(() => {
    console.error('The server took too long to stop; forcing it to exit.');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
  app
    .close()
    .then(() => {
      console.log('Server stopped.');
      process.exit(0);
    })
    .catch((e: unknown) => {
      console.error(e);
      process.exit(1);
    });
}
// SIGHUP is what Windows sends when the terminal window is closed.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => shutdown(signal));
}
