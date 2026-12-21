import type { ChessColor } from "@/types/game";

/** The phases of a game, in the order a game goes through them. */
export const GAME_PHASES = ["opening", "middlegame", "endgame"] as const;
export type GamePhase = typeof GAME_PHASES[number];

/** Rough phase from move number and non-pawn material on the board. */
export function gamePhase(ply: number, fen: string): GamePhase {
  const board = fen.split(" ")[0];
  const values: Record<string, number> = { q: 9, r: 5, b: 3, n: 3 };
  let material = 0;
  for (const ch of board.toLowerCase()) material += values[ch] ?? 0;
  if (material <= 26) return "endgame";
  return ply <= 24 ? "opening" : "middlegame";
}

/** The consecutive moves played in one phase, as indexes into the game's moves. */
export interface PhaseSpan { phase: GamePhase; first: number; last: number }

/** A phase as the review shows it: with each player's accuracy over its moves, once the whole game is analyzed. */
export type ReviewPhase = PhaseSpan & { accuracy: Record<ChessColor, number | null> | null };

/**
 * The game cut into the phases it went through. A game only moves forward: a late promotion
 * does not turn an endgame back into a middlegame. A phase the game never reached is left out.
 */
export function phaseSpans(moves: { ply: number; fenBefore: string }[]): PhaseSpan[] {
  const spans: PhaseSpan[] = [];
  let reached = 0;
  moves.forEach((move, index) => {
    reached = Math.max(reached, GAME_PHASES.indexOf(gamePhase(move.ply, move.fenBefore)));
    const current = spans[spans.length - 1];
    if (current?.phase === GAME_PHASES[reached]) current.last = index;
    else spans.push({ phase: GAME_PHASES[reached], first: index, last: index });
  });
  return spans;
}
