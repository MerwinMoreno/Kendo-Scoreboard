import type { LinkStatus } from '../realtime/court-connection.js';

const LABELS: Record<LinkStatus, string> = {
  connecting: 'Connecting…',
  connected: 'Connected',
  reconnecting: 'Reconnecting…',
};

/** Large, explicit status for operators. */
export function ConnectionBadge({ status }: { status: LinkStatus }) {
  const color =
    status === 'connected' ? 'bg-emerald-600 text-white' : 'animate-pulse bg-amber-400 text-black';
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-base font-semibold ${color}`}
    >
      <span className="size-3 rounded-full bg-current opacity-80" />
      {LABELS[status]}
    </span>
  );
}

/** Subtle corner indicator for displays: invisible while connected. */
export function DisplayLinkIndicator({ status }: { status: LinkStatus }) {
  if (status === 'connected') return null;
  return (
    <div
      role="status"
      className="fixed right-[1vw] bottom-[1vw] flex items-center gap-[0.6vw] rounded-full bg-black/70 px-[1vw] py-[0.5vw] text-[1.2vw] text-amber-300"
    >
      <span className="size-[0.9vw] animate-pulse rounded-full bg-amber-400" />
      {status === 'connecting' ? 'Connecting' : 'Link lost — showing last state'}
    </div>
  );
}
