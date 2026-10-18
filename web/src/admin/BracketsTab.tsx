import {
  bracketSize,
  type AdminMatchDto,
  type BracketDto,
  type DivisionDto,
  type EntryDto,
  type PlayerDto,
  type SeedingMode,
} from '@kendo/shared';
import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { MatchEditor } from './MatchEditor.js';
import { ReportButtons } from './ReportButtons.js';
import {
  Button,
  Card,
  Empty,
  ErrorText,
  Field,
  inputBaseClass,
  inputClass,
  useAction,
} from './ui.js';

/** Entrants, seeding and the bracket for one division at a time. */
export function BracketsTab({
  divisions,
  players,
  version,
}: {
  divisions: DivisionDto[];
  players: PlayerDto[];
  version: number;
}) {
  const [divisionId, setDivisionId] = useState<number | null>(null);
  const selected = divisions.find((d) => d.id === divisionId) ?? divisions[0] ?? null;

  if (!selected) return <Empty>Create a division first (Divisions tab).</Empty>;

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
                  {d.name} ({d.entryCount} entrant{d.entryCount === 1 ? '' : 's'})
                </option>
              ))}
            </select>
          </Field>
        </div>
        <ReportButtons divisionId={selected.id} />
      </div>
      <DivisionBracket key={selected.id} division={selected} players={players} version={version} />
    </div>
  );
}

function DivisionBracket({
  division,
  players,
  version,
}: {
  division: DivisionDto;
  players: PlayerDto[];
  version: number;
}) {
  const [entries, setEntries] = useState<EntryDto[]>([]);
  const [bracket, setBracket] = useState<BracketDto | null>(null);
  const [editing, setEditing] = useState<AdminMatchDto | null>(null);
  // Until the admin picks one, show the mode the current bracket was drawn with.
  const [chosenMode, setChosenMode] = useState<SeedingMode | null>(null);
  const load = useAction();
  const runLoad = load.run;

  // Refetch whenever the admin data refreshes (any change anywhere).
  useEffect(() => {
    void runLoad(async () => {
      const [e, b] = await Promise.all([
        api<EntryDto[]>('GET', `/api/divisions/${division.id}/entries`),
        api<BracketDto | null>('GET', `/api/divisions/${division.id}/bracket`),
      ]);
      setEntries(e);
      setBracket(b);
    });
  }, [division.id, version, runLoad]);

  const mode: SeedingMode = chosenMode ?? bracket?.seedingMode ?? 'manual';

  // Keep an open editor pointed at fresh data.
  const editingFresh = editing
    ? (bracket?.rounds.flatMap((r) => r.matches).find((m) => m.id === editing.id) ?? editing)
    : null;

  return (
    <div className="grid gap-4 2xl:grid-cols-[minmax(20rem,28rem)_1fr]">
      <EntrantsCard
        division={division}
        entries={entries}
        players={players}
        locked={bracket !== null}
        mode={mode}
      />
      <Card
        title={bracket ? `Bracket · ${bracket.size} places` : 'Bracket'}
        actions={
          <BracketActions
            division={division}
            bracket={bracket}
            entryCount={entries.length}
            mode={mode}
            onModeChange={setChosenMode}
          />
        }
      >
        <ErrorText error={load.error} />
        {bracket?.entriesChanged && (
          <p className="mb-3 rounded-lg bg-amber-500/15 p-2 text-sm text-amber-200">
            Entrants have changed since this bracket was made.
            {bracket.started
              ? ' Play has started, so it cannot be redrawn.'
              : ' Regenerate it to include them.'}
          </p>
        )}
        {bracket ? (
          <BracketView bracket={bracket} onSelect={setEditing} />
        ) : (
          <Empty>
            No bracket yet. Add at least two entrants, choose how to draw it, then generate it.
          </Empty>
        )}
      </Card>
      {editingFresh && <MatchEditor match={editingFresh} onClose={() => setEditing(null)} />}
    </div>
  );
}

function BracketActions({
  division,
  bracket,
  entryCount,
  mode,
  onModeChange,
}: {
  division: DivisionDto;
  bracket: BracketDto | null;
  entryCount: number;
  mode: SeedingMode;
  onModeChange: (mode: SeedingMode) => void;
}) {
  const act = useAction();
  if (bracket?.started) {
    return <span className="text-sm text-neutral-400">Play has started; the draw is locked.</span>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        className={`${inputBaseClass} min-h-9 text-sm`}
        aria-label="Seeding"
        value={mode}
        onChange={(e) => onModeChange(e.target.value as SeedingMode)}
      >
        <option value="manual">Use seeds (others random)</option>
        <option value="positions">Draw order (I place everyone)</option>
        <option value="random">Random draw</option>
      </select>
      <Button
        size="sm"
        tone="primary"
        disabled={act.pending || entryCount < 2}
        onClick={() => {
          if (
            bracket &&
            !window.confirm('Redraw the bracket? Its current matches will be replaced.')
          )
            return;
          void act.run(() => api('POST', `/api/divisions/${division.id}/bracket`, { mode }));
        }}
      >
        {bracket ? 'Regenerate' : 'Generate bracket'}
      </Button>
      {bracket && (
        <Button
          size="sm"
          tone="ghost"
          disabled={act.pending}
          onClick={() =>
            window.confirm('Delete this bracket and its matches?') &&
            act.run(() => api('DELETE', `/api/divisions/${division.id}/bracket`))
          }
        >
          Delete
        </Button>
      )}
      <ErrorText error={act.error} />
    </div>
  );
}

function EntrantsCard({
  division,
  entries,
  players,
  locked,
  mode,
}: {
  division: DivisionDto;
  entries: EntryDto[];
  players: PlayerDto[];
  locked: boolean;
  mode: SeedingMode;
}) {
  const [filter, setFilter] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [seedDraft, setSeedDraft] = useState<Record<number, string>>({});
  const add = useAction();
  const seeds = useAction();
  const remove = useAction();

  const entered = useMemo(() => new Set(entries.map((e) => e.playerId)), [entries]);
  const candidates = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return players
      .filter((p) => !entered.has(p.id))
      .filter((p) => !q || `${p.name} ${p.dojo}`.toLowerCase().includes(q));
  }, [players, entered, filter]);

  const positions = mode === 'positions';
  const places = bracketSize(Math.max(entries.length, 2));
  const byes = places - entries.length;
  // In draw order, list players in their saved chart order so the list reads like the chart.
  const shown = positions
    ? [...entries].sort((a, b) => (a.seed ?? Infinity) - (b.seed ?? Infinity))
    : entries;
  const noun = positions ? 'position' : 'seed';

  const seedValue = (e: EntryDto) => seedDraft[e.id] ?? (e.seed === null ? '' : String(e.seed));
  const seedsDirty = entries.some((e) => seedValue(e) !== (e.seed === null ? '' : String(e.seed)));

  return (
    <Card title={`Entrants (${entries.length})`}>
      <div className="flex flex-col gap-4">
        {entries.length === 0 ? (
          <Empty>No one is entered in {division.name} yet.</Empty>
        ) : (
          <>
            <p className="text-xs font-semibold tracking-widest text-neutral-400 uppercase">
              {positions
                ? 'Position · Player'
                : mode === 'random'
                  ? 'Seed (unused for a random draw) · Player'
                  : 'Seed · Player'}
            </p>
            <ul className="-mt-3 divide-y divide-neutral-800">
              {shown.map((e) => (
                <li key={e.id} className="flex items-center gap-2 py-1.5">
                  <input
                    className={`${inputBaseClass} min-h-9 w-16 shrink-0 text-center`}
                    inputMode="numeric"
                    aria-label={`${positions ? 'Position' : 'Seed'} for ${e.name}`}
                    placeholder="–"
                    value={seedValue(e)}
                    onChange={(ev) => setSeedDraft({ ...seedDraft, [e.id]: ev.target.value })}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{e.name}</p>
                    <p className="truncate text-xs text-neutral-400">{e.dojo}</p>
                  </div>
                  <Button
                    size="sm"
                    tone="ghost"
                    title={
                      e.matchCount > 0
                        ? 'In a match; delete the bracket first'
                        : `Remove ${e.name} from ${division.name}`
                    }
                    disabled={remove.pending || e.matchCount > 0}
                    onClick={() =>
                      remove.run(() =>
                        api('DELETE', `/api/divisions/${division.id}/entries/${e.id}`),
                      )
                    }
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
            <ErrorText error={remove.error ?? seeds.error} />
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                disabled={seeds.pending || !seedsDirty}
                onClick={async () => {
                  const ok = await seeds.run(() =>
                    api('PUT', `/api/divisions/${division.id}/seeds`, {
                      seeds: entries.map((e) => {
                        const v = seedValue(e).trim();
                        return { entryId: e.id, seed: v === '' ? null : Number(v) };
                      }),
                    }),
                  );
                  if (ok) setSeedDraft({});
                }}
              >
                Save {noun}s
              </Button>
              <span className="text-xs text-neutral-500">
                {positions
                  ? `Type each player's place on the chart, top to bottom (1–${places}): 1 fights 2, 3 fights 4, and so on. ${byes > 0 ? `Leave ${byes} number${byes > 1 ? 's' : ''} unused for bye${byes > 1 ? 's' : ''}, never both numbers of a pair.` : 'Every place is used, so there are no byes.'}`
                  : 'Seed 1 is the strongest. Unseeded players are drawn at random.'}
                {locked && ` Regenerate the bracket to apply new ${noun}s.`}
              </span>
            </div>
          </>
        )}

        <div className="flex flex-col gap-2 border-t border-neutral-800 pt-3">
          <h3 className="font-semibold">Add players</h3>
          <input
            className={inputClass}
            placeholder="Search name or dojo"
            aria-label="Search players to add"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {candidates.length === 0 ? (
            <p className="text-sm text-neutral-500">
              {players.length === 0
                ? 'Register players first.'
                : 'Everyone shown is already entered.'}
            </p>
          ) : (
            <ul className="max-h-64 overflow-y-auto rounded-lg border border-neutral-800">
              {candidates.map((p) => (
                <li key={p.id}>
                  <label className="flex min-h-10 cursor-pointer items-center gap-3 px-3 hover:bg-neutral-800">
                    <input
                      type="checkbox"
                      className="size-5"
                      checked={picked.has(p.id)}
                      onChange={(e) => {
                        const next = new Set(picked);
                        if (e.target.checked) next.add(p.id);
                        else next.delete(p.id);
                        setPicked(next);
                      }}
                    />
                    <span className="flex-1 truncate">{p.name}</span>
                    <span className="truncate text-xs text-neutral-400">{p.dojo}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <ErrorText error={add.error} />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={candidates.length === 0}
              onClick={() => setPicked(new Set(candidates.map((p) => p.id)))}
            >
              Select all shown
            </Button>
            <Button
              size="sm"
              tone="primary"
              disabled={add.pending || picked.size === 0}
              onClick={async () => {
                const ok = await add.run(() =>
                  api('POST', `/api/divisions/${division.id}/entries`, { playerIds: [...picked] }),
                );
                if (ok) setPicked(new Set());
              }}
            >
              Add {picked.size || ''} to {division.name}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

/** Rounds as columns, matches spaced so each lines up between the two that feed it. */
export function BracketView({
  bracket,
  onSelect,
}: {
  bracket: BracketDto;
  onSelect: (m: AdminMatchDto) => void;
}) {
  const firstRound = bracket.rounds[0]?.matches.length ?? 1;
  return (
    <div className="overflow-x-auto pb-2">
      <div
        className="grid gap-x-4"
        style={{
          gridTemplateColumns: `repeat(${bracket.rounds.length}, minmax(13rem, 1fr))`,
          gridTemplateRows: `auto repeat(${firstRound}, minmax(4.5rem, auto))`,
        }}
      >
        {bracket.rounds.map((r, col) => (
          <h3
            key={r.round}
            className="pb-2 text-sm font-semibold text-neutral-400"
            style={{ gridColumn: col + 1, gridRow: 1 }}
          >
            {r.label}
          </h3>
        ))}
        {bracket.rounds.map((r, col) => {
          const span = 2 ** col;
          return r.matches.map((m) => (
            <div
              key={m.id}
              className="flex items-center py-1"
              style={{ gridColumn: col + 1, gridRow: `${2 + (m.slot ?? 0) * span} / span ${span}` }}
            >
              <BracketMatch match={m} onSelect={onSelect} />
            </div>
          ));
        })}
      </div>
    </div>
  );
}

function BracketMatch({
  match: m,
  onSelect,
}: {
  match: AdminMatchDto;
  onSelect: (m: AdminMatchDto) => void;
}) {
  const bye = m.resultType === 'bye';
  const line = (side: 'red' | 'white') => {
    const c = m[side];
    const won = m.status === 'completed' && m.winnerSide === side;
    return (
      <div className={`flex items-center gap-2 px-2 py-1 ${won ? 'font-bold' : ''}`}>
        <span className={`size-2 rounded-full ${side === 'red' ? 'bg-aka' : 'bg-neutral-200'}`} />
        <span className={`flex-1 truncate ${c ? '' : 'text-neutral-500'}`}>
          {c?.name ?? (bye ? 'bye' : 'TBD')}
        </span>
        {won && !bye && <span className="text-amber-400">✓</span>}
      </div>
    );
  };
  const status = bye
    ? 'Bye'
    : m.status === 'completed'
      ? 'Done'
      : m.status === 'in_progress'
        ? `On court ${m.courtNumber ?? ''}`
        : m.courtNumber !== null
          ? `Court ${m.courtNumber}`
          : 'No court';

  return (
    <button
      type="button"
      disabled={bye}
      aria-label={`${m.matchNumber !== null ? `Match ${m.matchNumber}: ` : ''}${m.red?.name ?? (bye ? 'bye' : 'TBD')} vs ${m.white?.name ?? (bye ? 'bye' : 'TBD')}, ${status}`}
      onClick={() => onSelect(m)}
      className={`w-full rounded-lg border text-left text-sm ${
        m.status === 'in_progress'
          ? 'border-emerald-500 bg-emerald-950/40'
          : bye
            ? 'border-dashed border-neutral-800 text-neutral-500'
            : 'border-neutral-700 bg-neutral-900 hover:border-neutral-500'
      }`}
    >
      <div className="flex justify-between border-b border-neutral-800 px-2 py-0.5 text-xs text-neutral-400">
        <span>{m.matchNumber !== null ? `#${m.matchNumber}` : ''}</span>
        <span>{status}</span>
      </div>
      {line('red')}
      {line('white')}
    </button>
  );
}
