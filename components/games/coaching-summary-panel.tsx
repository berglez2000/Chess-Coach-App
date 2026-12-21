import { PROVIDERS } from "@/lib/coaching/providers";
import type { ReviewMark } from "@/lib/analysis/marks";
import type { GameCoachingSummary, ReviewGame, AnalysisStatus } from "@/types/saved-game";
import { MARKS } from "./move-mark";

export function CoachingSummaryPanel({ coaching, moves, marks = [], status, onSelectPly }: {
  coaching: GameCoachingSummary | null | undefined;
  moves: ReviewGame["moves"];
  /** The review mark of each move, by index: the same verdict the board and move list show. */
  marks?: (ReviewMark | null)[];
  status: AnalysisStatus;
  onSelectPly: (ply: number) => void;
}) {
  const positiveMoves = moves.filter(m => m.positiveHighlight);
  const annotatedMoves = moves.filter(m => m.coaching);

  if (!coaching) {
    if (status === "COMPLETED") {
      return (
        <section aria-labelledby="coaching-summary-heading" className="mt-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h3 id="coaching-summary-heading" className="text-lg font-semibold">Coaching summary</h3>
          <p className="mt-4 text-sm">Coaching summary unavailable. Saved moves and engine results remain available below.</p>
        </section>
      );
    }
    if (status === "FAILED") {
      return (
        <section aria-labelledby="coaching-summary-heading" className="mt-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h3 id="coaching-summary-heading" className="text-lg font-semibold">Coaching summary</h3>
          <p className="mt-4 text-sm">Coaching could not be generated. Use the retry button above.</p>
        </section>
      );
    }
    return null;
  }

  return (
    <section aria-labelledby="coaching-summary-heading" className="@container mt-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <h3 id="coaching-summary-heading" className="text-lg font-semibold">Coaching summary</h3>
      {/* Columns follow the card's own width: it is narrow beside the board on very wide screens. */}
      <div className="mt-4 grid gap-5 text-sm leading-relaxed @2xl:grid-cols-3">
        <div><h4 className="mb-2 font-semibold">Your main takeaway</h4><p>{coaching.summary}</p></div>
        {coaching.strengths[0] && <div><h4 className="mb-2 font-semibold">A strength to keep</h4><p>{coaching.strengths[0]}</p></div>}
        {coaching.improvements[0] && <div><h4 className="mb-2 font-semibold">Next time you play</h4><p>{coaching.improvements[0]}</p></div>}
      </div>
      <details className="mt-6 border-t border-[var(--border)] pt-4"><summary className="cursor-pointer text-sm font-semibold">Read full review</summary>
      <p className="mt-2 text-sm">Coached by {PROVIDERS[coaching.provider].label} · {coaching.model}</p>

      {coaching.strengths.length > 0 && (
        <div className="mt-4">
          <p className="font-semibold text-sm text-[var(--fg)]">Strengths</p>
          <ul className="mt-2 space-y-1 list-disc list-inside text-sm">
            {coaching.strengths.map((s, i) => <li key={i}>{s}</li>)}
          </ul>
        </div>
      )}

      {coaching.improvements.length > 0 && (
        <div className="mt-4">
          <p className="font-semibold text-sm text-[var(--fg)]">To improve</p>
          <ul className="mt-2 space-y-1 list-disc list-inside text-sm">
            {coaching.improvements.map((s, i) => <li key={i}>{s}</li>)}
          </ul>
        </div>
      )}

      {positiveMoves.length > 0 && <div className="mt-5">
        <h4 className="text-sm font-semibold">Positive highlights</h4>
        {positiveMoves.length > 0 ? (
          <nav aria-label="Positive highlights" className="mt-2 space-y-3">
            {positiveMoves.map(move => (
              <div key={move.ply}>
                <button type="button" onClick={() => onSelectPly(move.ply)}
                  className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-medium hover:bg-[var(--green)]/5 focus-visible:outline-2 focus-visible:outline-offset-2">
                  {move.moveNumber}{move.color === "WHITE" ? "." : "…"} {move.san} · Positive highlight
                </button>
                {move.coaching ? <>
                  {move.coaching.headline && <p className="mt-2 text-sm font-semibold">{move.coaching.headline}</p>}
                  <p className="mt-1 text-sm">{move.coaching.explanation}</p>
                  <p className="mt-1 text-sm"><span className="font-semibold">Lesson: </span>{move.coaching.lesson}</p>
                </> : <p className="mt-2 text-sm">Coaching for this highlight is unavailable.</p>}
              </div>
            ))}
          </nav>
        ) : <p className="mt-2 text-sm">No supported positive highlights were selected for this game.</p>}
      </div>}

      {annotatedMoves.length > 0 && (
        <div className="mt-5">
          <p className="font-semibold text-sm text-[var(--fg)]">Annotated moments</p>
          <nav aria-label="Annotated moments" className="mt-2 flex flex-wrap gap-2">
            {annotatedMoves.map(move => {
              const mark = marks[move.ply - 1] ?? null;
              return <button
                key={move.ply}
                type="button"
                onClick={() => onSelectPly(move.ply)}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-medium hover:bg-[var(--green)]/5 focus-visible:outline-2 focus-visible:outline-offset-2"
                aria-label={`Go to move ${move.moveNumber}${move.color === "WHITE" ? "." : "…"} ${move.san}${mark ? ` — ${mark}` : ""}`}
              >
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: mark ? MARKS[mark].color : "var(--quality-unknown)" }} aria-hidden="true" />
                {move.moveNumber}{move.color === "WHITE" ? "." : "…"} {move.san}
              </button>;
            })}
          </nav>
        </div>
      )}

      </details>
    </section>
  );
}
