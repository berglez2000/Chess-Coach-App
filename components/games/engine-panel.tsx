import type { NormalizedEvaluation } from "@/types/analysis";
import type { ChessColor } from "@/types/game";
import type { ReviewAnalysis } from "@/lib/analysis/review";
import type { LineStep } from "@/lib/analysis/lines";
import { winChanceLoss, type ReviewMark } from "@/lib/analysis/marks";
import { MARKS } from "./move-mark";

export function formatEvaluation(evaluation: NormalizedEvaluation | null | undefined): string {
  if (!evaluation) return "Not available";
  const { score } = evaluation;
  const qualifier = score.bound === "lower" ? "Lower bound: " : score.bound === "upper" ? "Upper bound: " : "";
  if (score.kind === "mate") return `${qualifier}${score.winner === "WHITE" ? "White" : "Black"} ${score.value === 0 ? "has delivered checkmate" : `mates in ${Math.abs(score.value)}`}`;
  return `${qualifier}${score.value > 0 ? "+" : ""}${(score.value / 100).toFixed(2)} pawns`;
}

/** The saved engine facts behind one move. `line` makes the suggested moves playable on the board. */
export function EnginePanel({ analysis, initial = false, color, mark, line, onPlayLine }: {
  analysis: ReviewAnalysis | null | undefined; initial?: boolean;
  /** Who played the move. */
  color?: ChessColor; mark?: ReviewMark | null;
  line?: LineStep[]; onPlayLine?: (index: number) => void;
}) {
  const current = initial ? analysis?.before : analysis?.after;
  const loss = analysis && color && !initial ? winChanceLoss(color, analysis) : null;
  const row = "flex items-baseline justify-between gap-4 py-1";
  return <section aria-labelledby="engine-panel-heading" className="text-sm">
    <h3 id="engine-panel-heading" className="text-base font-semibold">Engine analysis</h3>
    {analysis ? <>
      <dl className="mt-2 divide-y divide-[var(--border-light)]">
        {initial
          ? <div className={row}><dt className="text-[var(--fg-2)]">Starting position</dt><dd className="font-medium tabular-nums">{formatEvaluation(current)}</dd></div>
          : <>
            <div className={row}><dt className="text-[var(--fg-2)]">Before the move</dt><dd className="font-medium tabular-nums">{formatEvaluation(analysis.before)}</dd></div>
            <div className={row}><dt className="text-[var(--fg-2)]">After the move</dt><dd className="font-medium tabular-nums">{formatEvaluation(current)}</dd></div>
            <div className={row}><dt className="text-[var(--fg-2)]">Given up</dt><dd className="font-medium tabular-nums">{analysis.cpLoss === null ? "Not measured in centipawns" : `${analysis.cpLoss} cp`}{loss !== null && ` · ${loss.toFixed(1)}% winning chances`}</dd></div>
            <div className={row}><dt className="text-[var(--fg-2)]">Verdict</dt><dd className="font-medium">{mark ? MARKS[mark].label : "Not rated — the saved evidence is too thin"}</dd></div>
          </>}
        <div className={row}><dt className="text-[var(--fg-2)]">{initial ? "Engine’s first move" : "Engine’s choice"}</dt><dd className="font-semibold">{analysis.bestMoveSan ?? "Not available"}</dd></div>
      </dl>
      {line?.length && onPlayLine
        ? <nav aria-label="Engine line" className="mt-2 flex flex-wrap gap-1">{line.map((step, index) => <button key={index} type="button" onClick={() => onPlayLine(index + 1)}
            className="rounded bg-[var(--surface-2)] px-2 py-1 font-semibold hover:bg-[var(--surface-3)]">{step.san}</button>)}</nav>
        : analysis.pvSan.length > 0 && <p className="mt-2 text-[var(--fg-2)]">Line: {analysis.pvSan.slice(0, 8).join(" ")}{analysis.pvSan.length > 8 ? " …" : ""}</p>}
      <p className="mt-3 text-xs text-[var(--fg-3)]">Stockfish{current ? ` · depth ${current.depth}` : ""} · scores from White’s side · saved {analysis.analyzedAt.slice(0, 10)}</p>
    </> : <p className="mt-2">No saved engine analysis for this position.</p>}
  </section>;
}
