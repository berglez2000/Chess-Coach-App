import { DEFAULT_POSITION } from "chess.js";
import type { ChessColor } from "@/types/game";

export const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 } as const;
export type CapturablePiece = keyof typeof PIECE_VALUES;
export type PieceCounts = Record<CapturablePiece, number>;
/** Captured pieces are listed from the least to the most valuable. */
export const CAPTURE_ORDER: CapturablePiece[] = ["p", "n", "b", "r", "q"];

export interface Material {
  /** The opponent's pieces each player has taken off the board. */
  captured: Record<ChessColor, PieceCounts>;
  /** Points of material White is ahead by; negative when Black is ahead. */
  advantage: number;
}

function countPieces(fen: string, color: ChessColor): PieceCounts {
  const counts: PieceCounts = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  for (const symbol of fen.split(" ")[0]) {
    const piece = symbol.toLowerCase();
    if (piece in counts && (symbol !== piece) === (color === "WHITE")) counts[piece as CapturablePiece]++;
  }
  return counts;
}

/** Pieces `color` has lost since the starting position. */
function lostPieces(fen: string, startFen: string, color: ChessColor): PieceCounts {
  const start = countPieces(startFen, color);
  const now = countPieces(fen, color);
  const lost: PieceCounts = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  let promoted = 0;
  for (const piece of CAPTURE_ORDER) {
    lost[piece] = Math.max(0, start[piece] - now[piece]);
    if (piece !== "p") promoted += Math.max(0, now[piece] - start[piece]);
  }
  // A pawn that promoted left the board without being captured.
  lost.p = Math.max(0, lost.p - promoted);
  return lost;
}

const points = (counts: PieceCounts) => CAPTURE_ORDER.reduce((sum, piece) => sum + counts[piece] * PIECE_VALUES[piece], 0);

/**
 * Captures and material balance of a position, read from the board alone so that it works for any
 * position reached from `startFen`: a game move, a previewed suggestion or an explored variation.
 * The board cannot tell a promoted piece from an original one: once a pawn promotes to a piece
 * type its side had already lost, that earlier capture is listed as a pawn.
 */
export function material(fen: string, startFen: string = DEFAULT_POSITION): Material {
  return {
    captured: { WHITE: lostPieces(fen, startFen, "BLACK"), BLACK: lostPieces(fen, startFen, "WHITE") },
    advantage: points(countPieces(fen, "WHITE")) - points(countPieces(fen, "BLACK")),
  };
}
