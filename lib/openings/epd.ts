import { Chess } from "chess.js";

/**
 * A position without its move counters: the first four FEN fields (pieces, side to move, castling, en passant).
 * The opening book is keyed by this, so a position has one name whatever move order reached it.
 */
export function positionKey(fen: string): string {
  const fields = fen.trim().split(/\s+/);
  // chess.js 1.x names the en passant square only when a capture there is legal. FENs written
  // by other tools name it after every double pawn push, so those are rewritten the chess.js way.
  if (fields[3] && fields[3] !== "-") {
    try { return new Chess(fen).fen().split(" ").slice(0, 4).join(" "); } catch { /* Not a position chess.js accepts: keep the fields as given. */ }
  }
  return fields.slice(0, 4).join(" ");
}
