import { Chess, type Move } from "chess.js";

export interface LineStep {
  san: string;
  /** From and to squares, for the board's last-move highlight. */
  uci: string;
  fenAfter: string;
  /** One plain sentence about what the move does. */
  description: string;
}

const pieces = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" } as const;

function describe(move: Move, board: Chess): string {
  const mover = move.color === "w" ? "White" : "Black";
  if (board.isCheckmate()) return `${move.san} is checkmate.`;
  const check = board.isCheck() ? " with check" : "";
  if (move.isKingsideCastle() || move.isQueensideCastle()) return `${mover} castles ${move.isKingsideCastle() ? "kingside" : "queenside"}${check}.`;
  const promotion = move.promotion ? ` and promotes to a ${pieces[move.promotion]}` : "";
  if (move.captured) return `The ${pieces[move.piece]} takes the ${pieces[move.captured]} on ${move.to}${promotion}${check}.`;
  return `The ${pieces[move.piece]} goes to ${move.to}${promotion}${check}.`;
}

/**
 * Play saved engine moves (SAN or UCI) from a position, one step per legal move.
 * A stale or truncated line simply ends early, so the review never breaks on it.
 */
export function playLine(startFen: string, moves: readonly string[], limit = 10): LineStep[] {
  const steps: LineStep[] = [];
  let board: Chess;
  try { board = new Chess(startFen); } catch { return steps; }
  for (const text of moves.slice(0, limit)) {
    try {
      const move = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(text)
        ? board.move({ from: text.slice(0, 2), to: text.slice(2, 4), promotion: text[4] })
        : board.move(text);
      steps.push({ san: move.san, uci: move.from + move.to, fenAfter: board.fen(), description: describe(move, board) });
    } catch { break; }
  }
  return steps;
}
