import { useEffect, useState } from 'react';
import { api, ApiFailure, serverInfo, storedPin, storePin } from './api.js';
import { ArchiveTab } from './ArchiveTab.js';
import { BracketsTab } from './BracketsTab.js';
import { CourtsTab } from './CourtsTab.js';
import { DivisionsTab } from './DivisionsTab.js';
import { HistoryTab } from './HistoryTab.js';
import { MatchesTab } from './MatchesTab.js';
import { PlayersTab } from './PlayersTab.js';
import { CreateTournamentForm, SetupTab } from './SetupTab.js';
import { Button, Card, ErrorText, Field, inputClass, useAction } from './ui.js';
import { useAdminData } from './useAdminData.js';

const TABS = [
  ['courts', 'Courts'],
  ['brackets', 'Brackets'],
  ['matches', 'Matches'],
  ['history', 'History'],
  ['players', 'Players'],
  ['divisions', 'Divisions'],
  ['setup', 'Setup'],
  ['archive', 'Archive'],
] as const;
type Tab = (typeof TABS)[number][0];

/** '#players' → players; '#archive/12' → archive, viewing tournament 12. */
const routeFromHash = (): { tab: Tab; archiveId: number | null } => {
  const [first = '', second] = window.location.hash.slice(1).split('/');
  const tab = TABS.some(([id]) => id === first) ? (first as Tab) : 'courts';
  const archiveId = tab === 'archive' && second && /^\d+$/.test(second) ? Number(second) : null;
  return { tab, archiveId };
};

export function AdminScreen() {
  const [gate, setGate] = useState<'checking' | 'pin' | 'open'>('checking');

  useEffect(() => {
    let cancelled = false;
    serverInfo()
      .then(async ({ pinRequired }) => {
        if (!pinRequired) return 'open' as const;
        if (!storedPin()) return 'pin' as const;
        try {
          await api('POST', '/api/admin/check-pin');
          return 'open' as const;
        } catch {
          storePin(null);
          return 'pin' as const;
        }
      })
      .catch(() => 'open' as const) // server unreachable: let the data loader show the error
      .then((g) => !cancelled && setGate(g));
    return () => {
      cancelled = true;
    };
  }, []);

  if (gate === 'checking') return <p className="p-6 text-neutral-400">Loading…</p>;
  if (gate === 'pin') return <PinPrompt onUnlocked={() => setGate('open')} />;
  return <Admin />;
}

function Admin() {
  const { data, loaded, loadError, live, version } = useAdminData(true);
  const [route, setRoute] = useState(routeFromHash);
  const { tab, archiveId } = route;

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const t = data.tournament;
  const unassigned = data.matches.filter(
    (m) => m.courtId === null && (m.status === 'scheduled' || m.status === 'on_deck'),
  );

  return (
    <div className="min-h-full bg-neutral-950 text-neutral-50">
      <header className="sticky top-0 z-10 border-b border-neutral-800 bg-neutral-950/95 backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs tracking-widest text-neutral-400 uppercase">Admin</p>
            <h1 className="truncate text-xl font-bold">{t?.name ?? 'Kendo Scoreboard'}</h1>
          </div>
          {t && (
            <nav className="flex flex-wrap gap-1" aria-label="Admin sections">
              {TABS.map(([id, label]) => (
                <a
                  key={id}
                  href={`#${id}`}
                  aria-current={tab === id ? 'page' : undefined}
                  className={`rounded-lg px-4 py-2 font-semibold ${
                    tab === id
                      ? 'bg-neutral-100 text-neutral-900'
                      : 'text-neutral-300 hover:bg-neutral-800'
                  }`}
                >
                  {label}
                </a>
              ))}
            </nav>
          )}
          <span
            className={`ml-auto rounded-full px-3 py-1 text-sm font-semibold ${
              live ? 'bg-emerald-700/40 text-emerald-300' : 'animate-pulse bg-amber-400 text-black'
            }`}
            role="status"
          >
            {live ? 'Live' : 'Reconnecting…'}
          </span>
        </div>
      </header>

      <main className="p-4">
        {loadError && (
          <div className="mb-4">
            <ErrorText error={loadError} />
          </div>
        )}
        {!loaded ? (
          <p className="text-neutral-400">Loading…</p>
        ) : !t ? (
          <div className="mx-auto max-w-lg">
            <Card title="Create your tournament">
              <CreateTournamentForm />
            </Card>
          </div>
        ) : tab === 'archive' ? (
          <ArchiveTab version={version} openId={archiveId} />
        ) : tab === 'courts' ? (
          <CourtsTab board={data.board} courts={t.courts} unassigned={unassigned} />
        ) : tab === 'brackets' ? (
          <BracketsTab divisions={data.divisions} players={data.players} version={version} />
        ) : tab === 'matches' ? (
          <MatchesTab
            matches={data.matches}
            players={data.players}
            divisions={data.divisions}
            courts={t.courts}
          />
        ) : tab === 'history' ? (
          <HistoryTab divisions={data.divisions} version={version} tournamentName={t.name} />
        ) : tab === 'players' ? (
          <PlayersTab players={data.players} version={version} />
        ) : tab === 'divisions' ? (
          <DivisionsTab divisions={data.divisions} />
        ) : (
          <SetupTab key={t.id} tournament={t} />
        )}
      </main>
    </div>
  );
}

function PinPrompt({ onUnlocked }: { onUnlocked: () => void }) {
  const [pin, setPin] = useState('');
  const check = useAction();
  return (
    <div className="mx-auto mt-16 max-w-sm p-4">
      <Card title="Admin PIN">
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            storePin(pin.trim());
            const ok = await check.run(async () => {
              try {
                await api('POST', '/api/admin/check-pin');
              } catch (err) {
                storePin(null);
                throw err instanceof ApiFailure && err.code === 'BAD_PIN'
                  ? new Error('Wrong PIN')
                  : err;
              }
            });
            if (ok) onUnlocked();
          }}
        >
          <Field label="Enter the admin PIN">
            <input
              className={inputClass}
              type="password"
              inputMode="numeric"
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </Field>
          <ErrorText error={check.error} />
          <Button type="submit" tone="primary" disabled={check.pending || !pin.trim()}>
            Unlock
          </Button>
        </form>
      </Card>
    </div>
  );
}
