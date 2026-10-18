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

await app.fastify.listen({ host: config.host, port: config.port });

const hosts = config.host === '0.0.0.0' ? ['localhost', ...lanAddresses()] : [config.host];
const lines = [
  '',
  'Kendo Scoreboard is running. Open on any device on this network:',
  ...hosts.flatMap((h) => {
    const base = `http://${h}:${config.port}`;
    return [
      `  ${base}/admin`,
      `  ${base}/court/1/operator   (courts 1-4)`,
      `  ${base}/court/1/display`,
    ];
  }),
  `Database: ${config.dbPath}`,
  config.adminPin
    ? 'Admin PIN: required (set by ADMIN_PIN)'
    : 'Admin PIN: not set (anyone on the network can edit)',
  '',
];
console.log(lines.join('\n'));

let shuttingDown = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.fastify.log.info(`${signal} received, shutting down`);
    app
      .close()
      .then(() => process.exit(0))
      .catch((e: unknown) => {
        console.error(e);
        process.exit(1);
      });
  });
}
