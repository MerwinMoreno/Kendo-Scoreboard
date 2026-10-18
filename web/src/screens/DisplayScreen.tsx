import { matchView, nextQueued, type MatchSummary, type SideView } from '@kendo/shared';
import type { ReactNode } from 'react';
import { DisplayLinkIndicator } from '../components/ConnectionBadge.js';
import { useCourt, useServerNow } from '../realtime/hooks.js';

/** Client-facing scoreboard. All sizes are viewport units so it scales to any screen. */
export function DisplayScreen({ courtNumber }: { courtNumber: number }) {
  const { view } = useCourt(courtNumber, 'display');
  const now = useServerNow(view.clockOffsetMs);
  const snapshot = view.snapshot;
  const match = snapshot ? matchView(snapshot, now) : null;

  return (
    <div
      className="fixed inset-0 flex cursor-none flex-col overflow-hidden bg-black text-white select-none"
      onDoubleClick={toggleFullscreen}
    >
      {view.fatalError ? (
        <Centered>
          <p className="text-[4vw] font-bold">Court {courtNumber}</p>
          <p className="text-[2vw] text-amber-300">{view.fatalError}</p>
        </Centered>
      ) : !snapshot ? (
        <Centered>
          <p className="text-[4vw] font-bold">Court {courtNumber}</p>
          <p className="text-[2vw] text-neutral-400">Connecting…</p>
        </Centered>
      ) : match && !match.completed ? (
        <LiveMatch courtNumber={courtNumber} view={match} />
      ) : match ? (
        <FinishedMatch courtNumber={courtNumber} view={match} next={nextQueued(snapshot)} />
      ) : (
        <Idle courtNumber={courtNumber} next={nextQueued(snapshot)} />
      )}
      <DisplayLinkIndicator status={view.status} />
    </div>
  );
}

type View = NonNullable<ReturnType<typeof matchView>>;

function LiveMatch({ courtNumber, view }: { courtNumber: number; view: View }) {
  return (
    <>
      <Header courtNumber={courtNumber} match={view.match} />
      <div className="grid min-h-0 flex-1 grid-cols-2">
        <SidePanel side={view.red} />
        <SidePanel side={view.white} />
      </div>
      <footer className="flex h-[30vh] flex-col items-center justify-center bg-neutral-950">
        {view.outcomeText && view.progress === 'decided' && (
          <span className="truncate text-[min(3.5vw,6vh)] leading-tight font-black text-amber-400">
            {view.outcomeText}
          </span>
        )}
        <div className="flex items-center gap-[3vw]">
          {view.phase === 'encho' && (
            <span className="rounded-[1vw] bg-amber-400 px-[2vw] py-[0.5vh] text-[min(5vw,9vh)] leading-none font-black text-black">
              ENCHO
            </span>
          )}
          <span
            className={`font-clock tabular leading-none font-bold ${
              view.progress === 'decided' ? 'text-[16vh]' : 'text-[22vh]'
            } ${
              view.timeExpired
                ? 'text-red-500'
                : view.timerRunning
                  ? 'text-white'
                  : 'text-neutral-300'
            }`}
          >
            {view.timerMode === 'up' ? '+' : ''}
            {view.timerText}
          </span>
        </div>
      </footer>
    </>
  );
}

function FinishedMatch({
  courtNumber,
  view,
  next,
}: {
  courtNumber: number;
  view: View;
  next: MatchSummary | null;
}) {
  return (
    <>
      <Header courtNumber={courtNumber} match={view.match} />
      <div className="grid min-h-0 flex-1 grid-cols-2">
        <SidePanel side={view.red} />
        <SidePanel side={view.white} />
      </div>
      <footer className="flex h-[30vh] flex-col items-center justify-center gap-[2vh] bg-neutral-950">
        <span className="text-[5vw] font-black text-amber-400">{view.outcomeText}</span>
        {next && <NextLine next={next} />}
      </footer>
    </>
  );
}

function Idle({ courtNumber, next }: { courtNumber: number; next: MatchSummary | null }) {
  return (
    <Centered>
      <p className="text-[3vw] tracking-[0.3em] text-neutral-400 uppercase">Court</p>
      <p className="text-[25vh] leading-none font-black">{courtNumber}</p>
      {next ? (
        <NextLine next={next} />
      ) : (
        <p className="text-[2.5vw] text-neutral-500">No matches queued</p>
      )}
    </Centered>
  );
}

function Header({ courtNumber, match }: { courtNumber: number; match: MatchSummary }) {
  return (
    <header className="flex h-[9vh] items-center justify-between bg-neutral-900 px-[2vw] text-[3vh]">
      <span className="font-bold tracking-widest uppercase">Court {courtNumber}</span>
      <span className="text-neutral-300">
        {match.matchNumber !== null && `Match ${match.matchNumber}`}
        {match.divisionName && ` · ${match.divisionName}`}
        {match.roundLabel && ` · ${match.roundLabel}`}
      </span>
    </header>
  );
}

function SidePanel({ side }: { side: SideView }) {
  const red = side.side === 'red';
  const base = red ? 'bg-aka text-white' : 'bg-shiro text-black';
  return (
    <section
      className={`relative flex min-w-0 flex-col items-center justify-center gap-[3vh] px-[2vw] ${base} ${
        side.isWinner ? 'ring-[1vw] ring-amber-400 ring-inset' : ''
      }`}
    >
      <div className="w-full text-center">
        <p className="truncate text-[min(6vw,10vh)] leading-tight font-black">
          {side.competitor?.name ?? (red ? 'Red' : 'White')}
        </p>
        {side.competitor?.dojo && (
          <p
            className={`truncate text-[min(2.6vw,4.5vh)] ${red ? 'text-red-100' : 'text-neutral-600'}`}
          >
            {side.competitor.dojo}
          </p>
        )}
      </div>
      <div className="flex h-[16vh] items-center gap-[1.5vw]">
        {side.points.map((p) => (
          <span
            key={p.seq}
            className={`flex size-[min(11vw,16vh)] items-center justify-center rounded-full border-[0.6vw] text-[min(7vw,10vh)] font-black ${
              red ? 'border-white' : 'border-black'
            }`}
          >
            {p.symbol}
          </span>
        ))}
      </div>
      <div
        className="flex h-[6vh] items-center gap-[1vw] text-[min(4vw,6vh)]"
        aria-label={`${side.hansoku} hansoku`}
      >
        {Array.from({ length: side.hansoku }, (_, i) => (
          <span key={i}>▲</span>
        ))}
      </div>
    </section>
  );
}

function NextLine({ next }: { next: MatchSummary }) {
  return (
    <p className="text-[2.5vw] text-neutral-300">
      Next{next.matchNumber !== null && ` · Match ${next.matchNumber}`}
      {next.roundLabel && ` · ${next.roundLabel}`}:{' '}
      <span className="font-semibold text-red-400">{next.red?.name ?? 'TBD'}</span>
      {' vs '}
      <span className="font-semibold text-white">{next.white?.name ?? 'TBD'}</span>
    </p>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-[2vh]">{children}</div>
  );
}

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => undefined);
}
