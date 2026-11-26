import type { NetworkInterfaceInfo } from 'node:os';
import { describe, expect, it } from 'vitest';
import { lanAddresses } from './config.js';

const v4 = (address: string, mac: string, internal = false): NetworkInterfaceInfo => ({
  address,
  mac,
  internal,
  family: 'IPv4',
  netmask: '255.255.255.0',
  cidr: `${address}/24`,
});

describe('lanAddresses', () => {
  it('lists real network cards and skips loopback and virtual adapters', () => {
    expect(
      lanAddresses({
        // This laptop: VirtualBox host-only adapter named like a normal Ethernet card.
        'Ethernet 2': [v4('192.168.56.1', '0a:00:27:00:00:0b')],
        'Wi-Fi': [
          v4('192.168.100.148', '98:59:7a:ca:f3:d2'),
          { ...v4('fe80::1', '98:59:7a:ca:f3:d2'), family: 'IPv6', scopeid: 0 },
        ],
        'Loopback Pseudo-Interface 1': [v4('127.0.0.1', '00:00:00:00:00:00', true)],
        'vEthernet (WSL)': [v4('172.20.0.1', '00:15:5d:aa:bb:cc')],
        VMnet8: [v4('192.168.200.1', '00:50:56:c0:00:08')],
        Ethernet: [v4('10.0.0.5', 'c0:18:50:fc:57:ae')],
      }),
    ).toEqual(['192.168.100.148', '10.0.0.5']);
  });

  it('returns nothing when only virtual or internal adapters exist', () => {
    expect(
      lanAddresses({
        'Ethernet 2': [v4('192.168.56.1', '0a:00:27:00:00:0b')],
        lo: [v4('127.0.0.1', '00:00:00:00:00:00', true)],
      }),
    ).toEqual([]);
  });
});
