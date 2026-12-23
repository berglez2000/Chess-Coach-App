import type { NormalizedEvaluation } from "@/types/analysis";
import { winPercent } from "@/lib/analysis/accuracy";
import { playLine, type LineStep } from "@/lib/analysis/lines";
import type { Candidate } from "./contract";

/** A candidate's moves replayed from the analysed position, so each one can be shown on the board. */
export function candidateSteps(fen: string, candidate: Candidate): LineStep[] {
  return playLine(fen, candidate.moves.map(move => move.uci), candidate.moves.length);
}

/** Where a line's numbering starts: the move number in the FEN and whether White moves first. */
export function lineStart(fen: string): { number: number; white: boolean } {
  const fields = fen.split(" ");
  return { number: Number(fields[5]) || 1, white: fields[1] !== "b" };
}

/** The number written before a half-move of a line: "13." before each White move, "13…" only when Black opens the line. */
export function movePrefix(start: { number: number; white: boolean }, index: number): string | null {
  const white = start.white === (index % 2 === 0);
  if (!white && index > 0) return null;
  return `${start.number + Math.floor((index + (start.white ? 0 : 1)) / 2)}${white ? "." : "…"}`;
}

/** The mover's own next moves in a line: the plan, drawn as arrows on the position it starts from. */
export function planMoves(steps: readonly LineStep[], count = 4): LineStep[] {
  return steps.filter((_, index) => index % 2 === 0).slice(0, count);
}

/** How far a candidate is behind the first choice, seen from the side to move. `pawns` is null when a mate is involved. */
export function gapToBest(best: NormalizedEvaluation, other: NormalizedEvaluation, whiteToMove: boolean): { pawns: number | null; chances: number } {
  const side = whiteToMove ? 1 : -1;
  return {
    pawns: best.score.kind === "cp" && other.score.kind === "cp" ? side * (best.score.value - other.score.value) / 100 : null,
    chances: side * (winPercent(best) - winPercent(other)),
  };
}
/** Below this many percent of winning chances, two moves are equally good in practice. */
export const EQUAL_CHANCES = 2;

// Pieces, side to move, castling rights and en-passant square: the position, whatever the move counters say.
const position = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
/** What a move does, whenever it is played: the piece and the square it lands on. */
function idea(san: string): string {
  const text = san.replace(/[+#]/g, "");
  if (text.startsWith("O-O")) return text;
  return (/^[KQRBN]/.test(text) ? text[0] : "P") + (/([a-h][1-8])(?:=[QRBN])?$/.exec(text)?.[1] ?? text);
}

export type SharedPlan = { kind: "transposition" } | { kind: "moves"; moves: string[] };
/**
 * How a line relates to a better-ranked one over its first moves: it reaches the same position by another
 * move order, or the side to move plays at least two of the same moves in both. A rule of thumb, not a proof
 * that the plans match.
 */
export function sharedPlan(line: readonly LineStep[], better: readonly LineStep[], depth = 8): SharedPlan | null {
  const reached = new Set(better.slice(0, depth).map(step => position(step.fenAfter)));
  if (line.slice(0, depth).some(step => reached.has(position(step.fenAfter)))) return { kind: "transposition" };
  const theirs = new Set(planMoves(better, depth / 2).map(step => idea(step.san)));
  const moves = planMoves(line, depth / 2).filter(step => theirs.has(idea(step.san))).map(step => step.san);
  return moves.length >= 2 ? { kind: "moves", moves } : null;
}
