import { networkInterfaces } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export interface ServerConfig {
  host: string;
  port: number;
  dbPath: string;
  /** Built web app; served if it exists. */
  webDistDir: string;
  /** Seed demo data into an empty database. */
  demo: boolean;
  /** Optional shared PIN required for admin changes. */
  adminPin: string | null;
}

/** Value of a `--name=value` command-line flag. */
const flag = (argv: string[], name: string) =>
  argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

export function loadConfig(argv = process.argv, env = process.env): ServerConfig {
  return {
    host: env.HOST ?? '0.0.0.0',
    port: Number(flag(argv, 'port') ?? env.PORT ?? 3000),
    dbPath: resolve(flag(argv, 'db') ?? env.DB_PATH ?? resolve(repoRoot, 'data/kendo.db')),
    webDistDir: resolve(repoRoot, 'web/dist'),
    demo: argv.includes('--demo') || env.DEMO === '1',
    adminPin: env.ADMIN_PIN?.trim() ? env.ADMIN_PIN.trim() : null,
  };
}

/** IPv4 addresses other devices on the LAN can use to reach this host. */
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces()).flatMap((list) =>
    (list ?? []).filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address),
  );
}
