import {
  moveInOrder,
  type AdminMatchDto,
  type CourtBoardDto,
  type CourtInfo,
  type MatchSummary,
} from '@kendo/shared';
import { api } from './api.js';
import { Button, Card, Empty, ErrorText, inputClass, useAction } from './ui.js';

const PROGRESS_LABELS = {
  not_loaded: 'Loading',
  ready: 'Ready to start',
  in_progress: 'In progress',
  decided: 'Waiting for confirmation',
  completed: 'Finished',
} as const;

/** The live view of every court: what is on now and what is next. */
export function CourtsTab({
  board,
  courts,
  unassigned,
}: {
  board: CourtBoardDto[];
  courts: CourtInfo[];
  unassigned: AdminMatchDto[];
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
        {board.map((b) => (
          <CourtCard key={b.court.id} entry={b} courts={courts} />
        ))}
      </div>
      <Card title={`Unassigned matches (${unassigned.length})`}>
        {unassigned.length === 0 ? (
          <Empty>Every waiting match is on a court.</Empty>
        ) : (
          <ul className="divide-y divide-neutral-800">
            {unassigned.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 py-2">
                <MatchLabel match={m} />
                <MoveSelect match={m} courts={courts} currentCourtId={null} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function CourtCard({ entry, courts }: { entry: CourtBoardDto; courts: CourtInfo[] }) {
  const reorder = useAction();
  const ids = entry.queue.map((m) => m.id);
  const move = (id: number, delta: number) =>
    reorder.run(() =>
      api('PUT', `/api/courts/${entry.court.id}/queue`, { matchIds: moveInOrder(ids, id, delta) }),
    );
  const n = entry.court.number;

  return (
    <Card
      title={`Court ${n}`}
      actions={
        <div className="flex gap-3 text-sm">
          <a
            className="text-emerald-400 underline"
            href={`/court/${n}/operator`}
            target="_blank"
            rel="noreferrer"
          >
            Operator
          </a>
          <a
            className="text-emerald-400 underline"
            href={`/court/${n}/display`}
            target="_blank"
            rel="noreferrer"
          >
            Display
          </a>
        </div>
      }
    >
      <div className="mb-3 rounded-lg bg-neutral-800 p-3">
        <p className="text-xs tracking-widest text-neutral-400 uppercase">Now</p>
        {entry.current ? (
          <>
            <MatchLabel match={entry.current.match} />
            <p className="text-sm text-amber-300">
              {entry.current.progress === 'completed' || entry.current.progress === 'decided'
                ? (entry.current.outcomeText ?? PROGRESS_LABELS[entry.current.progress])
                : PROGRESS_LABELS[entry.current.progress]}
            </p>
          </>
        ) : (
          <p className="text-neutral-500">Nothing loaded</p>
        )}
      </div>
      <p className="mb-1 text-xs tracking-widest text-neutral-400 uppercase">
        Queue ({entry.queue.length})
      </p>
      <ErrorText error={reorder.error} />
      {entry.queue.length === 0 ? (
        <Empty>No matches queued.</Empty>
      ) : (
        <ol className="flex flex-col gap-2">
          {entry.queue.map((m, i) => (
            <li key={m.id} className="rounded-lg border border-neutral-800 p-2">
              <div className="flex items-start gap-2">
                <span className="w-6 pt-0.5 text-right font-mono text-neutral-500">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <MatchLabel match={m} />
                </div>
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    title="Move up"
                    disabled={reorder.pending || i === 0}
                    onClick={() => move(m.id, -1)}
                  >
                    ▲
                  </Button>
                  <Button
                    size="sm"
                    title="Move down"
                    disabled={reorder.pending || i === entry.queue.length - 1}
                    onClick={() => move(m.id, 1)}
                  >
                    ▼
                  </Button>
                </div>
              </div>
              <div className="mt-2 flex items-center gap-2 pl-8">
                <MoveSelect match={m} courts={courts} currentCourtId={entry.court.id} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function MoveSelect({
  match,
  courts,
  currentCourtId,
}: {
  match: MatchSummary;
  courts: CourtInfo[];
  currentCourtId: number | null;
}) {
  const assign = useAction();
  return (
    <>
      <select
        className={`${inputClass} min-h-9 max-w-48 text-sm`}
        aria-label={`Move match ${match.matchNumber ?? ''} to court`}
        value=""
        disabled={assign.pending}
        onChange={(e) => {
          const v = e.target.value;
          void assign.run(() =>
            api('POST', `/api/matches/${match.id}/court`, {
              courtId: v === 'none' ? null : Number(v),
            }),
          );
        }}
      >
        <option value="" disabled>
          {currentCourtId === null ? 'Assign to court…' : 'Move to…'}
        </option>
        {courts
          .filter((c) => c.id !== currentCourtId)
          .map((c) => (
            <option key={c.id} value={c.id}>
              Court {c.number}
            </option>
          ))}
        {currentCourtId !== null && <option value="none">Unassign</option>}
      </select>
      <ErrorText error={assign.error} />
    </>
  );
}

function MatchLabel({ match: m }: { match: MatchSummary }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-xs text-neutral-400">
        {m.matchNumber !== null && `Match ${m.matchNumber}`}
        {m.divisionName && ` · ${m.divisionName}`}
        {m.roundLabel && ` · ${m.roundLabel}`}
      </p>
      <p className="truncate">
        <span className="font-semibold text-red-400">{m.red?.name ?? 'TBD'}</span>
        <span className="text-neutral-500"> vs </span>
        <span className="font-semibold">{m.white?.name ?? 'TBD'}</span>
      </p>
    </div>
  );
}
