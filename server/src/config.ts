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

/**
 * Network cards that exist only inside this computer (VirtualBox, VMware, Hyper-V/WSL,
 * Docker). Their addresses look real but no phone or tablet can ever reach them, so
 * listing them sends staff to a dead address.
 */
const VIRTUAL_MAC_PREFIXES = [
  '0a:00:27', // VirtualBox host-only
  '08:00:27', // VirtualBox
  '00:50:56', // VMware
  '00:0c:29', // VMware
  '00:05:69', // VMware
  '00:1c:14', // VMware
  '00:15:5d', // Hyper-V, WSL
  '02:42:', // Docker
];
const VIRTUAL_NAME = /virtualbox|vmware|vethernet|hyper-v|wsl|docker|vboxnet|virbr|^br-/i;

/** IPv4 addresses other devices on the LAN can use to reach this host. */
export function lanAddresses(
  interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces(),
): string[] {
  return Object.entries(interfaces).flatMap(([name, list]) =>
    (list ?? [])
      .filter((i) => i.family === 'IPv4' && !i.internal)
      .filter(
        (i) =>
          !VIRTUAL_NAME.test(name) &&
          !VIRTUAL_MAC_PREFIXES.some((p) => i.mac.toLowerCase().startsWith(p)),
      )
      .map((i) => i.address),
  );
}
