import type { ChessColor } from "@/types/game";
import type { ReviewAnalysis } from "./review";
import { winPercent } from "./accuracy";

/** How the review labels a move. Ordered from best to worst. */
export const REVIEW_MARKS = ["best", "excellent", "good", "inaccuracy", "mistake", "blunder"] as const;
export type ReviewMark = typeof REVIEW_MARKS[number];

/**
 * Winning chances, in percentage points, a move may give up before it earns the next mark.
 * These are Chess.com's published expected-points bands. Centipawns alone overstate small
 * slips in decided positions: +7.9 to +6.5 costs three points and is still a good move.
 */
export const MARK_POLICY = { version: 1, excellent: 2, good: 5, inaccuracy: 10, mistake: 20 } as const;

const plain = (san: string) => san.replace(/[+#]/g, "");

/** Winning chances the mover gave up with this move, or null without both evaluations. */
export function winChanceLoss(color: ChessColor, analysis: Pick<ReviewAnalysis, "before" | "after">): number | null {
  if (!analysis.before || !analysis.after) return null;
  const before = winPercent(analysis.before), after = winPercent(analysis.after);
  return Math.max(0, color === "WHITE" ? before - after : after - before);
}

/** The review mark of an analyzed move, or null when the saved evidence cannot support one. */
export function reviewMark(move: { san: string; color: ChessColor; analysis?: ReviewAnalysis | null }): ReviewMark | null {
  const { analysis } = move;
  if (!analysis) return null;
  // The engine's own choice is best even when two separate searches disagree about its score.
  if (analysis.reason === "checkmate" || analysis.reason === "forced" || (analysis.bestMoveSan && plain(analysis.bestMoveSan) === plain(move.san))) return "best";
  if (analysis.quality === "unknown") return null;
  const loss = winChanceLoss(move.color, analysis);
  if (loss === null) return null;
  if (loss < MARK_POLICY.excellent) return "excellent";
  if (loss < MARK_POLICY.good) return "good";
  if (loss < MARK_POLICY.inaccuracy) return "inaccuracy";
  return loss < MARK_POLICY.mistake ? "mistake" : "blunder";
}

export const isError = (mark: ReviewMark | null | undefined): mark is "inaccuracy" | "mistake" | "blunder" =>
  mark === "inaccuracy" || mark === "mistake" || mark === "blunder";
