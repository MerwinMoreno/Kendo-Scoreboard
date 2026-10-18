import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CourtConnection, type CourtView } from './court-connection.js';

/** Live connection to one court. The returned view always reflects the server. */
export function useCourt(
  courtNumber: number,
  role: 'operator' | 'display',
): { view: CourtView; connection: CourtConnection } {
  // Construction does not connect; the effect owns the socket's lifetime.
  const connection = useMemo(() => new CourtConnection(courtNumber, role), [courtNumber, role]);

  useEffect(() => {
    connection.open();
    return () => connection.close();
  }, [connection]);

  const view = useSyncExternalStore(connection.subscribe, connection.getView);
  return { view, connection };
}

/**
 * Server time, re-rendered every `intervalMs`. Only drives repainting of the
 * countdown; the timer's value always comes from server timestamps.
 */
export function useServerNow(clockOffsetMs: number, intervalMs = 100): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now + clockOffsetMs;
}
