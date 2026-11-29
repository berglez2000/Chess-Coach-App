import type { ChessColor } from "@/types/game";
import type { NormalizedEvaluation } from "@/types/analysis";

/** Lichess's published accuracy model. Chess.com's formula is proprietary, so its figures differ by a few points. */
export const ACCURACY_POLICY = { version: 1, cpCeiling: 1000, minWindow: 2, maxWindow: 8, minWeight: 0.5, maxWeight: 12 } as const;

export interface AccuracyMove {
  color: ChessColor;
  analysis?: { before: NormalizedEvaluation | null; after: NormalizedEvaluation | null } | null;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** White's winning chances in percent. A mate counts as the centipawn ceiling for its winner. */
export function winPercent({ score }: NormalizedEvaluation): number {
  const ceiling = ACCURACY_POLICY.cpCeiling;
  const cp = score.kind === "mate" ? (score.winner === "WHITE" ? ceiling : -ceiling) : clamp(score.value, -ceiling, ceiling);
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/** Accuracy of one move, from the mover's winning chances before and after it. */
export function moveAccuracy(before: number, after: number): number {
  if (after >= before) return 100;
  // The final +1 is Lichess's allowance for imperfect engine analysis.
  return clamp(103.1668100711649 * Math.exp(-0.04354415386753951 * (before - after)) - 3.166924740191411 + 1, 0, 100);
}

function deviation(values: number[]): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

/** Accuracy of each player over a whole game, or null for a player without evaluated moves. */
export function gameAccuracy(moves: AccuracyMove[]): Record<ChessColor, number | null> {
  // Winning chances of every position in order. A missing evaluation repeats the previous position.
  const first = moves[0]?.analysis?.before;
  const positions = [first ? winPercent(first) : 50];
  for (const move of moves) positions.push(move.analysis?.after ? winPercent(move.analysis.after) : positions[positions.length - 1]);
  const size = clamp(Math.floor(moves.length / 10), ACCURACY_POLICY.minWindow, ACCURACY_POLICY.maxWindow);
  const totals = { WHITE: { weighted: 0, weight: 0, reciprocal: 0, count: 0 }, BLACK: { weighted: 0, weight: 0, reciprocal: 0, count: 0 } };
  for (const [index, move] of moves.entries()) {
    if (!move.analysis?.before || !move.analysis.after) continue;
    // Moves in volatile phases weigh more: the weight is the spread of winning chances around the move.
    const start = Math.max(0, index - (size - 2));
    const weight = clamp(deviation(positions.slice(start, start + size)), ACCURACY_POLICY.minWeight, ACCURACY_POLICY.maxWeight);
    // Each move uses its own stored evaluations, so results from separate analysis runs never mix within a move.
    const before = winPercent(move.analysis.before);
    const after = winPercent(move.analysis.after);
    const accuracy = move.color === "WHITE" ? moveAccuracy(before, after) : moveAccuracy(100 - before, 100 - after);
    const total = totals[move.color];
    total.weighted += accuracy * weight; total.weight += weight;
    total.reciprocal += 1 / Math.max(1, accuracy); total.count += 1;
  }
  // The harmonic mean keeps a single blunder from being averaged away.
  const result = ({ weighted, weight, reciprocal, count }: typeof totals.WHITE) => count === 0 ? null : (weighted / weight + count / reciprocal) / 2;
  return { WHITE: result(totals.WHITE), BLACK: result(totals.BLACK) };
}
