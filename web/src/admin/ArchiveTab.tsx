import type {
  AdminMatchDto,
  BracketDto,
  DivisionDto,
  PlayerDto,
  TournamentDto,
  TournamentSummaryDto,
} from '@kendo/shared';
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { BracketView } from './BracketsTab.js';
import { MatchLogDialog, PlayerHistoryDialog } from './HistoryDialogs.js';
import { HistoryTab } from './HistoryTab.js';
import { ReportButtons } from './ReportButtons.js';
import { Button, Card, Empty, ErrorText, Field, inputClass, Modal, useAction } from './ui.js';

const dateOf = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/** Every tournament held on this laptop; past ones open read-only. */
export function ArchiveTab({ version, openId }: { version: number; openId: number | null }) {
  return openId === null ? <TournamentList version={version} /> : <PastTournament id={openId} />;
}

function TournamentList({ version }: { version: number }) {
  const [list, setList] = useState<TournamentSummaryDto[] | null>(null);
  const load = useAction();
  const run = load.run;
  useEffect(() => {
    void run(async () => setList(await api<TournamentSummaryDto[]>('GET', '/api/tournaments')));
  }, [version, run]);

  return (
    <Card title="Tournament archive">
      <p className="mb-3 text-sm text-neutral-400">
        Every tournament run on this laptop. Starting a new tournament (Setup tab) keeps the old one
        here with all its results, brackets and match logs.
      </p>
      <ErrorText error={load.error} />
      {list && list.length === 0 && <Empty>No tournaments yet.</Empty>}
      <ul className="flex flex-col gap-2">
        {list?.map((t) => (
          <li key={t.id}>
            <a
              href={t.current ? '#courts' : `#archive/${t.id}`}
              className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl border border-neutral-800 bg-neutral-900 p-4 hover:border-neutral-600"
            >
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-lg font-semibold">
                  <span className="truncate">{t.name}</span>
                  {t.current && (
                    <span className="rounded-full bg-emerald-700/50 px-2 py-0.5 text-xs text-emerald-100">
                      Current
                    </span>
                  )}
                </p>
                <p className="text-sm text-neutral-400">{dateOf(t.createdAt)}</p>
              </div>
              <p className="text-sm text-neutral-300">
                {t.playerCount} players · {t.divisionCount} division
                {t.divisionCount === 1 ? '' : 's'} · {t.completedCount}/{t.matchCount} matches
                played
              </p>
              <span className="text-sm font-semibold text-emerald-400">
                {t.current ? 'Open admin →' : 'View results →'}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </Card>
  );
}

type Section = 'results' | 'brackets' | 'players';

/** A past tournament, read-only: its results, brackets (with PDFs) and players. */
function PastTournament({ id }: { id: number }) {
  const [tournament, setTournament] = useState<TournamentDto | null>(null);
  const [divisions, setDivisions] = useState<DivisionDto[]>([]);
  const [players, setPlayers] = useState<PlayerDto[]>([]);
  const [section, setSection] = useState<Section>('results');
  const load = useAction();
  const run = load.run;

  useEffect(() => {
    void run(async () => {
      const [t, d, p] = await Promise.all([
        api<TournamentDto>('GET', `/api/tournament?tournament=${id}`),
        api<DivisionDto[]>('GET', `/api/divisions?tournament=${id}`),
        api<PlayerDto[]>('GET', `/api/players?tournament=${id}`),
      ]);
      setTournament(t);
      setDivisions(d);
      setPlayers(p);
    });
  }, [id, run]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <a href="#archive" className="text-sm font-semibold text-emerald-400 hover:underline">
          ← All tournaments
        </a>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-2xl font-bold">{tournament?.name ?? 'Loading…'}</h2>
          {tournament && (
            <p className="text-sm text-neutral-400">
              {dateOf(tournament.createdAt)} · read-only archive
            </p>
          )}
        </div>
        <nav className="flex gap-1" aria-label="Archive sections">
          {(
            [
              ['results', 'Results'],
              ['brackets', 'Brackets'],
              ['players', 'Players'],
            ] as const
          ).map(([s, label]) => (
            <button
              key={s}
              type="button"
              aria-pressed={section === s}
              onClick={() => setSection(s)}
              className={`rounded-lg px-4 py-2 font-semibold ${
                section === s
                  ? 'bg-neutral-100 text-neutral-900'
                  : 'text-neutral-300 hover:bg-neutral-800'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>
      <ErrorText error={load.error} />
      {tournament && tournament.current && (
        <p className="rounded-lg bg-emerald-800/30 px-3 py-2 text-sm text-emerald-100">
          This is now the current tournament.{' '}
          <a className="underline" href="#courts">
            Open it in the admin →
          </a>
        </p>
      )}
      {tournament && !tournament.current && <ArchiveActions tournament={tournament} />}
      {tournament &&
        (section === 'results' ? (
          <HistoryTab
            divisions={divisions}
            version={0}
            tournamentId={id}
            tournamentName={tournament.name}
          />
        ) : section === 'brackets' ? (
          <ArchivedBrackets divisions={divisions} />
        ) : (
          <ArchivedPlayers players={players} />
        ))}
    </div>
  );
}

function ArchivedBrackets({ divisions }: { divisions: DivisionDto[] }) {
  const [divisionId, setDivisionId] = useState<number | null>(null);
  const [bracket, setBracket] = useState<BracketDto | null>(null);
  const [openMatch, setOpenMatch] = useState<AdminMatchDto | null>(null);
  const load = useAction();
  const run = load.run;
  const selected = divisions.find((d) => d.id === divisionId) ?? divisions[0] ?? null;
  const selectedId = selected?.id ?? null;

  useEffect(() => {
    if (selectedId === null) return;
    void run(async () =>
      setBracket(await api<BracketDto | null>('GET', `/api/divisions/${selectedId}/bracket`)),
    );
  }, [selectedId, run]);

  if (!selected) return <Empty>This tournament had no divisions.</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full max-w-sm">
          <Field label="Division">
            <select
              className={inputClass}
              value={selected.id}
              onChange={(e) => setDivisionId(Number(e.target.value))}
            >
              {divisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <ReportButtons divisionId={selected.id} />
      </div>
      <Card title={bracket ? `Bracket · ${bracket.size} places` : 'Bracket'}>
        <ErrorText error={load.error} />
        {bracket ? (
          <BracketView bracket={bracket} onSelect={setOpenMatch} />
        ) : (
          <Empty>This division had no bracket. Its matches are listed under Results.</Empty>
        )}
      </Card>
      {openMatch && (
        <MatchLogDialog matchId={openMatch.id} version={0} onClose={() => setOpenMatch(null)} />
      )}
    </div>
  );
}

function ArchivedPlayers({ players }: { players: PlayerDto[] }) {
  const [filter, setFilter] = useState('');
  const [historyOf, setHistoryOf] = useState<number | null>(null);
  const [logOf, setLogOf] = useState<number | null>(null);
  const q = filter.trim().toLowerCase();
  const shown = q
    ? players.filter((p) => `${p.name} ${p.dojo}`.toLowerCase().includes(q))
    : players;

  return (
    <Card
      title={`Players (${players.length})`}
      actions={
        <input
          className={`${inputClass} max-w-64`}
          placeholder="Search name or dojo"
          aria-label="Search players"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      }
    >
      {shown.length === 0 ? (
        <Empty>No players.</Empty>
      ) : (
        <ul className="divide-y divide-neutral-800">
          {shown.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setHistoryOf(p.id)}
                className="flex w-full items-center gap-3 px-2 py-2 text-left hover:bg-neutral-800"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{p.name}</span>
                  <span className="block truncate text-sm text-neutral-400">
                    {p.dojo || 'No dojo'} · {p.matchCount} match{p.matchCount === 1 ? '' : 'es'}
                  </span>
                </span>
                <span className="text-sm text-emerald-400">Record →</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {historyOf !== null && (
        <PlayerHistoryDialog
          playerId={historyOf}
          version={0}
          onClose={() => setHistoryOf(null)}
          onOpenMatch={(id) => {
            setHistoryOf(null);
            setLogOf(id);
          }}
        />
      )}
      {logOf !== null && (
        <MatchLogDialog matchId={logOf} version={0} onClose={() => setLogOf(null)} />
      )}
    </Card>
  );
}

/** Reopen a past tournament as the current one, or delete it for good. */
function ArchiveActions({ tournament }: { tournament: TournamentDto }) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [typed, setTyped] = useState('');
  const act = useAction();

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-neutral-400">
          Reopen this tournament to continue it (for example, day two of an event). The current
          tournament moves to the archive, and the courts switch over.
        </p>
        <Button
          tone="primary"
          disabled={act.pending}
          onClick={async () => {
            if (
              !window.confirm(
                `Make "${tournament.name}" the current tournament? Court screens will switch to it.`,
              )
            )
              return;
            if (await act.run(() => api('POST', `/api/tournaments/${tournament.id}/reopen`))) {
              window.location.hash = '#courts';
            }
          }}
        >
          Reopen as current
        </Button>
        <Button tone="ghost" disabled={act.pending} onClick={() => setConfirmingDelete(true)}>
          Delete…
        </Button>
      </div>
      <ErrorText error={act.error} />
      {confirmingDelete && (
        <Modal title="Delete tournament" onClose={() => setConfirmingDelete(false)}>
          <p>
            This permanently deletes <strong>{tournament.name}</strong>: its players, divisions,
            brackets, results and match logs. It cannot be undone.
          </p>
          <p className="text-sm text-neutral-400">
            Tip: download the PDFs and the CSV first if you want to keep the results.
          </p>
          <Field label={`Type the tournament name to confirm: ${tournament.name}`}>
            <input
              className={inputClass}
              value={typed}
              autoFocus
              onChange={(e) => setTyped(e.target.value)}
            />
          </Field>
          <ErrorText error={act.error} />
          <div className="flex gap-2">
            <Button
              tone="danger"
              disabled={act.pending || typed.trim() !== tournament.name.trim()}
              onClick={async () => {
                if (await act.run(() => api('DELETE', `/api/tournaments/${tournament.id}`))) {
                  window.location.hash = '#archive';
                }
              }}
            >
              Delete permanently
            </Button>
            <Button tone="ghost" onClick={() => setConfirmingDelete(false)}>
              Cancel
            </Button>
          </div>
        </Modal>
      )}
    </Card>
  );
}
