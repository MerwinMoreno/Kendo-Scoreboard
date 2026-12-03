import {
  bestOffset,
  clockSample,
  type Ack,
  type ClientToServerEvents,
  type ClockSample,
  type CourtSnapshot,
  type OperatorCommand,
  type OperatorCommandInput,
  type ServerToClientEvents,
} from '@kendo/shared';
import { io, type Socket } from 'socket.io-client';

export type LinkStatus = 'connecting' | 'connected' | 'reconnecting';

export interface CourtView {
  status: LinkStatus;
  /** Last state received from the server; kept while disconnected. */
  snapshot: CourtSnapshot | null;
  /** Add to Date.now() to get server time. */
  clockOffsetMs: number;
  /** Set when the court cannot be joined (e.g. it does not exist). */
  fatalError: string | null;
}

const ACK_TIMEOUT_MS = 5_000;
const CLOCK_SAMPLES = 5;
const CLOCK_RESYNC_MS = 30_000;
const JOIN_RETRY_MS = 5_000;

/** crypto.randomUUID needs a secure context; LAN pages are plain http, so build one by hand. */
export function newCommandId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const notConnected: Ack = {
  ok: false,
  error: { code: 'INTERNAL', message: 'Not connected to the server. Wait for the link to return.' },
};

/**
 * One court's live link. Holds no state of its own beyond the last server snapshot.
 * Exposes a subscribe/getView pair for React's useSyncExternalStore.
 */
export class CourtConnection {
  private readonly socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  private view: CourtView = {
    status: 'connecting',
    snapshot: null,
    clockOffsetMs: 0,
    fatalError: null,
  };
  private readonly listeners = new Set<() => void>();
  private clockTimer: ReturnType<typeof setInterval> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly courtNumber: number,
    private readonly role: 'operator' | 'display',
  ) {
    this.socket = io({ autoConnect: false, reconnectionDelay: 500, reconnectionDelayMax: 3_000 });
    this.socket.on('connect', () => void this.onConnect());
    this.socket.on('disconnect', () => {
      // Never replay taps made while offline: drop anything Socket.IO buffered.
      this.socket.sendBuffer = [];
      this.update({ status: 'reconnecting' });
    });
    this.socket.on('court:state', (snapshot) => this.update({ snapshot }));
    this.socket.on('court:rejoin', () => void this.join());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getView = (): CourtView => this.view;

  /** Connect (or reconnect after close). Safe to call repeatedly. */
  open(): void {
    if (this.clockTimer === undefined) {
      this.clockTimer = setInterval(() => void this.syncClock(), CLOCK_RESYNC_MS);
    }
    this.socket.connect();
  }

  close(): void {
    clearInterval(this.clockTimer);
    clearTimeout(this.retryTimer);
    this.clockTimer = undefined;
    this.socket.disconnect();
  }

  async command(cmd: OperatorCommandInput): Promise<Ack> {
    const matchId = this.view.snapshot?.current?.match.id;
    if (matchId === undefined) {
      return { ok: false, error: { code: 'NOT_JOINED', message: 'No match is loaded' } };
    }
    if (!this.socket.connected) return notConnected;
    try {
      return await this.socket.timeout(ACK_TIMEOUT_MS).emitWithAck('match:command', {
        ...cmd,
        matchId,
        clientCmdId: newCommandId(),
      } as OperatorCommand);
    } catch {
      return timeoutAck;
    }
  }

  async loadMatch(matchId: number): Promise<Ack> {
    if (!this.socket.connected) return notConnected;
    try {
      return await this.socket
        .timeout(ACK_TIMEOUT_MS)
        .emitWithAck('match:load', { matchId, clientCmdId: newCommandId() });
    } catch {
      return timeoutAck;
    }
  }

  /** Take a waiting match off this court's queue. */
  async dequeueMatch(matchId: number): Promise<Ack> {
    if (!this.socket.connected) return notConnected;
    try {
      return await this.socket
        .timeout(ACK_TIMEOUT_MS)
        .emitWithAck('match:dequeue', { matchId, clientCmdId: newCommandId() });
    } catch {
      return timeoutAck;
    }
  }

  private async onConnect(): Promise<void> {
    if (await this.join()) await this.syncClock();
  }

  /** Join the court room. A court that does not exist yet is retried until it does. */
  private async join(): Promise<boolean> {
    clearTimeout(this.retryTimer);
    try {
      const res = await this.socket
        .timeout(ACK_TIMEOUT_MS)
        .emitWithAck('court:join', { courtNumber: this.courtNumber, role: this.role });
      if (res.ok) {
        this.update({ status: 'connected', snapshot: res.data, fatalError: null });
        return true;
      }
      // E.g. no tournament yet: show why, drop any stale state, and try again shortly.
      this.update({ status: 'connected', snapshot: null, fatalError: res.error.message });
      this.retryTimer = setTimeout(() => void this.join(), JOIN_RETRY_MS);
      return false;
    } catch {
      // Join timed out; reconnecting runs onConnect again.
      this.socket.disconnect().connect();
      return false;
    }
  }

  private async syncClock(): Promise<void> {
    if (!this.socket.connected) return;
    const samples: ClockSample[] = [];
    for (let i = 0; i < CLOCK_SAMPLES; i++) {
      try {
        const t0 = Date.now();
        const serverNow = await this.socket.timeout(2_000).emitWithAck('time:ping', t0);
        samples.push(clockSample(t0, serverNow, Date.now()));
      } catch {
        break;
      }
    }
    if (samples.length > 0) this.update({ clockOffsetMs: bestOffset(samples) });
  }

  private update(patch: Partial<CourtView>): void {
    this.view = { ...this.view, ...patch };
    for (const l of this.listeners) l();
  }
}

const timeoutAck: Ack = {
  ok: false,
  error: {
    code: 'INTERNAL',
    message: 'No reply from the server. Check the scoreboard before trying again.',
  },
};
