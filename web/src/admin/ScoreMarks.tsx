import { scoreMarks, type ScoreSummary, type Side } from '@kendo/shared';

/**
 * A match score like "(M) K – D": the first point of the match is circled, as on the
 * scoreboard; the rest are plain letters. Renders nothing for a match not yet played.
 */
export function ScoreMarks({ score }: { score: ScoreSummary | null }) {
  if (!score) return null;
  const side = (s: Side) => {
    const marks = scoreMarks(score, s);
    if (marks.length === 0) return <span className="px-0.5 text-neutral-500">·</span>;
    return marks.map((m, i) => (
      <span
        key={i}
        className={`inline-flex size-[1.5em] items-center justify-center rounded-full border ${
          m.first ? 'border-current' : 'border-transparent'
        }`}
      >
        {m.symbol}
      </span>
    ));
  };
  return (
    <span className="inline-flex items-center font-mono whitespace-nowrap">
      {side('red')}
      <span className="mx-1 text-neutral-500">–</span>
      {side('white')}
      {score.encho && <span className="ml-1.5 font-sans text-xs text-neutral-400">(encho)</span>}
    </span>
  );
}
