/**
 * NTP-style clock offset estimation. A client sends its local time t0, the server
 * replies with its own time, and the client notes the receive time t1.
 * offset = serverTime - client midpoint, so `serverNow ≈ clientNow + offset`.
 */
export interface ClockSample {
  offsetMs: number;
  rttMs: number;
}

export function clockSample(
  clientSendMs: number,
  serverNowMs: number,
  clientReceiveMs: number,
): ClockSample {
  const rttMs = Math.max(0, clientReceiveMs - clientSendMs);
  return { offsetMs: serverNowMs - (clientSendMs + rttMs / 2), rttMs };
}

/** The lowest-latency sample is the least affected by asymmetric delay. */
export function bestOffset(samples: readonly ClockSample[]): number {
  let best: ClockSample | undefined;
  for (const s of samples) if (!best || s.rttMs < best.rttMs) best = s;
  return best ? best.offsetMs : 0;
}

export const toServerTime = (clientNowMs: number, offsetMs: number): number =>
  clientNowMs + offsetMs;
