import type { PlayerDto } from '@kendo/shared';

const PIN_KEY = 'kendo-admin-pin';

/** The PIN lives only for this browser tab's session. Storage may be unavailable; that's fine. */
export function storedPin(): string | null {
  try {
    return sessionStorage.getItem(PIN_KEY);
  } catch {
    return null;
  }
}

export function storePin(pin: string | null): void {
  try {
    if (pin === null) sessionStorage.removeItem(PIN_KEY);
    else sessionStorage.setItem(PIN_KEY, pin);
  } catch {
    // Private mode: the PIN is kept in memory by the caller instead.
  }
}

export class ApiFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly existing?: PlayerDto,
  ) {
    super(message);
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export async function api<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const pin = storedPin();
  if (pin) headers['x-admin-pin'] = pin;

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiFailure('NETWORK', 'Cannot reach the server. Check the network and try again.');
  }
  let json: {
    ok: boolean;
    data?: T;
    error?: { code: string; message: string; existing?: PlayerDto };
  };
  try {
    json = await res.json();
  } catch {
    throw new ApiFailure('INTERNAL', `Unexpected server response (${res.status})`);
  }
  if (!json.ok || !res.ok) {
    const e = json.error ?? { code: 'INTERNAL', message: `Request failed (${res.status})` };
    throw new ApiFailure(e.code, e.message, e.existing);
  }
  return json.data as T;
}

export async function serverInfo(): Promise<{ pinRequired: boolean }> {
  const res = await fetch('/api/health');
  return (await res.json()) as { pinRequired: boolean };
}
