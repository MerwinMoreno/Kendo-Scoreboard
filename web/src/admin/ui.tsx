import { useCallback, useState, type ReactNode } from 'react';
import { ApiFailure } from './api.js';

/**
 * Run one admin request at a time and keep its error for display. Returns true on
 * success so callers can reset forms.
 */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (fn: () => Promise<unknown>): Promise<boolean> => {
    setPending(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e instanceof ApiFailure || e instanceof Error ? e.message : 'Something went wrong');
      return false;
    } finally {
      setPending(false);
    }
  }, []);
  return { pending, error, setError, run };
}

const BUTTON_TONES = {
  primary: 'bg-emerald-600 text-white hover:bg-emerald-500',
  secondary: 'bg-neutral-700 text-white hover:bg-neutral-600',
  danger: 'bg-red-700 text-white hover:bg-red-600',
  ghost: 'bg-transparent text-neutral-300 hover:bg-neutral-800',
} as const;

export function Button({
  tone = 'secondary',
  size = 'md',
  type = 'button',
  disabled,
  onClick,
  title,
  children,
}: {
  tone?: keyof typeof BUTTON_TONES;
  size?: 'sm' | 'md';
  type?: 'button' | 'submit';
  disabled?: boolean;
  onClick?: () => unknown;
  title?: string;
  children: ReactNode;
}) {
  const sizing = size === 'sm' ? 'min-h-9 px-3 text-sm' : 'min-h-11 px-4';
  return (
    <button
      type={type}
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick ? () => void onClick() : undefined}
      className={`rounded-lg font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${sizing} ${BUTTON_TONES[tone]}`}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-sm font-medium text-neutral-300">{label}</span>
      {children}
      {hint && <span className="text-xs text-neutral-500">{hint}</span>}
    </label>
  );
}

/** Input styling without a width, for controls that set their own. */
export const inputBaseClass =
  'min-h-11 rounded-lg border border-neutral-700 bg-neutral-900 px-3 text-base text-neutral-50 focus:border-emerald-500 focus:outline-none';
export const inputClass = `${inputBaseClass} w-full`;

export function Card({
  title,
  actions,
  children,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4">
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lg font-bold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-red-900/60 px-3 py-2 text-sm text-red-100">
      {error}
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-4 text-center text-neutral-500">{children}</p>;
}

/** "m:ss" ↔ ms helpers for rule inputs. */
export const msToMinutes = (ms: number) => Math.round((ms / 60_000) * 100) / 100;
export const minutesToMs = (min: number) => Math.round(min * 60_000);

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-20 flex items-center justify-center overflow-y-auto bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label={title}
        className="flex w-full max-w-xl flex-col gap-4 rounded-2xl border border-neutral-800 bg-neutral-900 p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-xl font-bold">{title}</h2>
          <Button tone="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}
