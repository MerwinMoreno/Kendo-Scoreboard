import {
  RESULT_LABELS,
  sideName,
  type AdminMatchDto,
  type CourtInfo,
  type DivisionDto,
  type PlayerDto,
} from '@kendo/shared';
import { useMemo, useState } from 'react';
import { MatchEditor } from './MatchEditor.js';
import { api } from './api.js';
import { Button, Card, Empty, ErrorText, Field, inputClass, useAction } from './ui.js';

const STATUS_LABELS: Record<AdminMatchDto['status'], string> = {
  scheduled: 'Waiting',
  on_deck: 'Next up',
  in_progress: 'On court',
  completed: 'Done',
};

export function MatchesTab({
  matches,
  players,
  divisions,
  courts,
}: {
  matches: AdminMatchDto[];
  players: PlayerDto[];
  divisions: DivisionDto[];
  courts: CourtInfo[];
}) {
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(18rem,24rem)_1fr]">
      <Card title="Create match">
        <CreateMatchForm players={players} divisions={divisions} courts={courts} />
      </Card>
      <Card title={`Matches (${matches.length})`}>
        {matches.length === 0 ? (
          <Empty>No matches yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left">
              <thead className="text-sm text-neutral-400">
                <tr>
                  <th className="py-2 pr-2">No.</th>
                  <th className="pr-2">Division</th>
                  <th className="pr-2">Red</th>
                  <th className="pr-2">White</th>
                  <th className="pr-2">Court</th>
                  <th className="pr-2">Status</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800">
                {matches.map((m) => (
                  <MatchRow key={m.id} match={m} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function MatchRow({ match: m }: { match: AdminMatchDto }) {
  const del = useAction();
  const [editing, setEditing] = useState(false);
  const waiting = m.status === 'scheduled' || m.status === 'on_deck';
  const winner = m.winnerSide ? m[m.winnerSide] : null;
  return (
    <tr>
      <td className="py-2 pr-2 font-mono">{m.matchNumber}</td>
      <td className="pr-2">
        {m.divisionName}
        {m.roundLabel && <span className="block text-xs text-neutral-400">{m.roundLabel}</span>}
      </td>
      <td className="pr-2 text-red-400">{m.red?.name ?? 'TBD'}</td>
      <td className="pr-2">{m.white?.name ?? 'TBD'}</td>
      <td className="pr-2">{m.courtNumber ?? '—'}</td>
      <td className="pr-2 text-sm">
        {m.status === 'completed' && m.winnerSide && m.resultType
          ? `${winner?.name ?? sideName(m.winnerSide)} won · ${RESULT_LABELS[m.resultType]}`
          : STATUS_LABELS[m.status]}
      </td>
      <td className="text-right whitespace-nowrap">
        <Button size="sm" onClick={() => setEditing(true)}>
          Edit
        </Button>
        {editing && <MatchEditor match={m} onClose={() => setEditing(false)} />}
        {waiting && m.bracketId === null && (
          <Button
            size="sm"
            tone="ghost"
            disabled={del.pending}
            title={`Delete match ${m.matchNumber}`}
            onClick={() =>
              window.confirm(`Delete match ${m.matchNumber}?`) &&
              del.run(() => api('DELETE', `/api/matches/${m.id}`))
            }
          >
            Delete
          </Button>
        )}
        <ErrorText error={del.error} />
      </td>
    </tr>
  );
}

function CreateMatchForm({
  players,
  divisions,
  courts,
}: {
  players: PlayerDto[];
  divisions: DivisionDto[];
  courts: CourtInfo[];
}) {
  const [divisionId, setDivisionId] = useState('');
  const [redId, setRedId] = useState('');
  const [whiteId, setWhiteId] = useState('');
  const [courtId, setCourtId] = useState('');
  const create = useAction();

  // Default to the only division, a common case for small events.
  const onlyDivision = divisions.length === 1 ? divisions[0] : undefined;
  const effectiveDivision = divisionId || (onlyDivision ? String(onlyDivision.id) : '');
  const sorted = useMemo(
    () => [...players].sort((a, b) => a.name.localeCompare(b.name)),
    [players],
  );

  if (divisions.length === 0 || players.length < 2) {
    return (
      <Empty>
        {divisions.length === 0 ? 'Add a division first. ' : ''}
        {players.length < 2 ? 'Add at least two players first.' : ''}
      </Empty>
    );
  }

  const label = (p: PlayerDto) => (p.dojo ? `${p.name} — ${p.dojo}` : p.name);

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await create.run(() =>
          api('POST', '/api/matches', {
            divisionId: Number(effectiveDivision),
            redPlayerId: Number(redId),
            whitePlayerId: Number(whiteId),
            courtId: courtId ? Number(courtId) : null,
          }),
        );
        if (ok) {
          setRedId('');
          setWhiteId('');
        }
      }}
    >
      <Field label="Division">
        <select
          className={inputClass}
          value={effectiveDivision}
          onChange={(e) => setDivisionId(e.target.value)}
        >
          <option value="">Choose…</option>
          {divisions.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Red (aka)">
        <select className={inputClass} value={redId} onChange={(e) => setRedId(e.target.value)}>
          <option value="">Choose player…</option>
          {sorted.map((p) => (
            <option key={p.id} value={p.id} disabled={String(p.id) === whiteId}>
              {label(p)}
            </option>
          ))}
        </select>
      </Field>
      <Field label="White (shiro)">
        <select className={inputClass} value={whiteId} onChange={(e) => setWhiteId(e.target.value)}>
          <option value="">Choose player…</option>
          {sorted.map((p) => (
            <option key={p.id} value={p.id} disabled={String(p.id) === redId}>
              {label(p)}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Court" hint="Added to the end of that court's queue">
        <select className={inputClass} value={courtId} onChange={(e) => setCourtId(e.target.value)}>
          <option value="">Not assigned yet</option>
          {courts.map((c) => (
            <option key={c.id} value={c.id}>
              Court {c.number}
            </option>
          ))}
        </select>
      </Field>
      <ErrorText error={create.error} />
      <Button
        type="submit"
        tone="primary"
        disabled={create.pending || !effectiveDivision || !redId || !whiteId}
      >
        Create match
      </Button>
    </form>
  );
}
