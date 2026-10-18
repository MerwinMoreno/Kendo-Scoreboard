import {
  RESULT_LABELS,
  sideName,
  type AdminMatchDto,
  type EntryDto,
  type Side,
} from '@kendo/shared';
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Button, ErrorText, Field, inputClass, Modal, useAction } from './ui.js';

/**
 * Admin edits for one match: change or swap players before it starts, and set or
 * correct its result. Every change is logged in the match's event history by the server.
 */
export function MatchEditor({ match, onClose }: { match: AdminMatchDto; onClose: () => void }) {
  const waiting = match.status === 'scheduled' || match.status === 'on_deck';
  const title = `Match ${match.matchNumber ?? ''}${match.roundLabel ? ` · ${match.roundLabel}` : ''}`;
  return (
    <Modal title={title} onClose={onClose}>
      <p className="text-sm text-neutral-400">
        {match.divisionName}
        {match.courtNumber !== null && ` · Court ${match.courtNumber}`}
        {match.status === 'completed' && match.winnerSide && match.resultType && (
          <>
            {' '}
            · {match[match.winnerSide]?.name ?? sideName(match.winnerSide)} won (
            {RESULT_LABELS[match.resultType]})
          </>
        )}
        {match.status === 'in_progress' && ' · on court now'}
      </p>
      {waiting && match.divisionId !== null && (
        <PlayersEditor match={match} divisionId={match.divisionId} onDone={onClose} />
      )}
      {match.red && match.white ? (
        <ResultEditor match={match} onDone={onClose} />
      ) : (
        <p className="text-sm text-neutral-400">A result can be set once both players are known.</p>
      )}
    </Modal>
  );
}

function PlayersEditor({
  match,
  divisionId,
  onDone,
}: {
  match: AdminMatchDto;
  divisionId: number;
  onDone: () => void;
}) {
  const [entries, setEntries] = useState<EntryDto[] | null>(null);
  const [red, setRed] = useState(match.red ? String(match.red.entryId) : '');
  const [white, setWhite] = useState(match.white ? String(match.white.entryId) : '');
  const [note, setNote] = useState('');
  const save = useAction();
  const load = useAction();

  const runLoad = load.run;
  useEffect(() => {
    void runLoad(async () =>
      setEntries(await api<EntryDto[]>('GET', `/api/divisions/${divisionId}/entries`)),
    );
  }, [divisionId, runLoad]);

  const option = (e: EntryDto) => (
    <option key={e.id} value={e.id}>
      {e.name}
      {e.dojo ? ` — ${e.dojo}` : ''}
    </option>
  );

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-neutral-800 p-3">
      <h3 className="font-semibold">Players</h3>
      <ErrorText error={load.error} />
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
        <Field label="Red (aka)">
          <select className={inputClass} value={red} onChange={(e) => setRed(e.target.value)}>
            <option value="">TBD</option>
            {entries?.map(option)}
          </select>
        </Field>
        <Button
          title="Swap red and white"
          onClick={() => {
            setRed(white);
            setWhite(red);
          }}
        >
          ⇄
        </Button>
        <Field label="White (shiro)">
          <select className={inputClass} value={white} onChange={(e) => setWhite(e.target.value)}>
            <option value="">TBD</option>
            {entries?.map(option)}
          </select>
        </Field>
      </div>
      <Field label="Note (optional)">
        <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <ErrorText error={save.error} />
      <div>
        <Button
          tone="primary"
          disabled={save.pending || entries === null}
          onClick={async () => {
            const ok = await save.run(() =>
              api('PUT', `/api/matches/${match.id}/players`, {
                redEntryId: red ? Number(red) : null,
                whiteEntryId: white ? Number(white) : null,
                note,
              }),
            );
            if (ok) onDone();
          }}
        >
          Save players
        </Button>
      </div>
    </section>
  );
}

function ResultEditor({ match, onDone }: { match: AdminMatchDto; onDone: () => void }) {
  const [winner, setWinner] = useState<Side | null>(match.winnerSide);
  const [reason, setReason] = useState('');
  const save = useAction();
  const correcting = match.status === 'completed';

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-neutral-800 p-3">
      <h3 className="font-semibold">{correcting ? 'Correct the result' : 'Set the result'}</h3>
      <p className="text-sm text-neutral-400">
        {correcting
          ? 'Use this if the result was entered wrongly. The winner moves on in the bracket unless their next match has already been played.'
          : 'For a forfeit, no-show or a decision made off the court. This ends the match.'}
      </p>
      <div className="grid grid-cols-2 gap-3">
        {(['red', 'white'] as const).map((side) => (
          <button
            key={side}
            type="button"
            aria-pressed={winner === side}
            aria-label={`${match[side]?.name ?? sideName(side)} wins`}
            onClick={() => setWinner(side)}
            className={`min-h-14 rounded-xl border-2 px-3 font-semibold ${
              winner === side
                ? 'border-amber-400 bg-amber-400/20'
                : 'border-neutral-700 bg-neutral-800'
            }`}
          >
            <span className={side === 'red' ? 'text-red-400' : ''}>{match[side]?.name}</span> wins
          </button>
        ))}
      </div>
      <Field label="Reason (required, kept in the match history)">
        <input
          className={inputClass}
          value={reason}
          placeholder={
            correcting ? 'e.g. Point entered for the wrong side' : 'e.g. White did not show'
          }
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
      <ErrorText error={save.error} />
      <div>
        <Button
          tone={correcting ? 'danger' : 'primary'}
          disabled={save.pending || winner === null || !reason.trim()}
          onClick={async () => {
            if (correcting && !window.confirm('Change the recorded result of this match?')) return;
            const ok = await save.run(() =>
              api('PUT', `/api/matches/${match.id}/result`, { winner, reason }),
            );
            if (ok) onDone();
          }}
        >
          {correcting ? 'Correct result' : 'Set result'}
        </Button>
      </div>
    </section>
  );
}
