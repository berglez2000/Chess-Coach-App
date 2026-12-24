import { expect, it } from "vitest";
import { parsePgn } from "@/lib/pgn/parse";
import { POSITION_HISTORY_PLIES, positionHistory, positionPrefixes, type PositionHistoryRow } from "@/lib/games/position-history";

const moves = (pgn: string) => parsePgn(`${pgn} *`).moves;
/** Another saved game as the query returns it: one row for each of its moves. */
const other = (gameId: string, pgn: string, result = "*", playedAt: string | null = null): PositionHistoryRow[] =>
  moves(pgn).map(({ ply, san, fenBefore }) => ({ gameId, ply, san, fenBefore, game: { result, playedAt: playedAt ? new Date(playedAt) : null, createdAt: new Date("2026-01-01") } }));

const italian = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5";

it("speaks on the first move the other games never played from the position, and nowhere else", () => {
  const history = positionHistory(moves(`${italian} 4. d3 Nf6 5. O-O`), [
    ...other("a", `${italian} 4. c3 Nf6 5. d3`, "1-0", "2026-12-01"), ...other("b", `${italian} 4. c3 Nf6 5. d4`, "0-1", "2026-12-10"), ...other("c", `${italian} 4. d4`, "1/2-1/2"),
  ], "WHITE");
  expect([...history.keys()]).toEqual([7]);
  expect(history.get(7)).toEqual({ games: 3, moves: [
    { san: "c3", games: 2, record: { wins: 1, draws: 0, losses: 1 }, gameId: "b", ply: 7 },
    { san: "d4", games: 1, record: { wins: 0, draws: 1, losses: 0 }, gameId: "c", ply: 7 },
  ] });
});

it("counts results from the owner's side and leaves unfinished games out of them", () => {
  const history = positionHistory(moves("1. e4 c5"), [...other("a", "1. e4 e5", "1-0"), ...other("b", "1. e4 e5", "0-1"), ...other("c", "1. e4 e5")], "BLACK");
  expect(history.get(2)).toEqual({ games: 3, moves: [{ san: "e5", games: 3, record: { wins: 1, draws: 0, losses: 1 }, gameId: "a", ply: 2 }] });
});

it("finds a position reached by another move order, and speaks again when the game leaves it", () => {
  // Both games stand the same after six moves, with the pawn moves and castling in a different order.
  const history = positionHistory(moves(`${italian} 4. d3 Nf6 5. O-O d6 6. c3 a6`), other("a", `${italian} 4. c3 Nf6 5. d3 d6 6. O-O h6`, "1-0"), "WHITE");
  expect([...history.keys()]).toEqual([7, 12]);
  expect(history.get(12)).toEqual({ games: 1, moves: [{ san: "h6", games: 1, record: { wins: 1, draws: 0, losses: 0 }, gameId: "a", ply: 12 }] });
});

it("counts a game that repeats a position once, with the move it played first", () => {
  const history = positionHistory(moves("1. Nf3 Nf6 2. d4"), other("a", "1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. c4"), "WHITE");
  expect(history.get(3)).toEqual({ games: 1, moves: [{ san: "Ng1", games: 1, record: { wins: 0, draws: 0, losses: 0 }, gameId: "a", ply: 3 }] });
});

it("says nothing without other games, or for a game that never leaves them", () => {
  expect(positionHistory(moves(italian), [], "WHITE").size).toBe(0);
  expect(positionHistory(moves(italian), other("a", `${italian} 4. c3`), "WHITE").size).toBe(0);
});

it("looks no further than the first forty half-moves and asks for each position once, without its move counters", () => {
  const shuffle = moves(`1. Nf3 Nf6 2. Ng1 Ng8 ${Array.from({ length: 20 }, (_, index) => `${index + 3}. ${index % 2 ? "Ng1 Ng8" : "Nf3 Nf6"}`).join(" ")}`);
  expect(shuffle.length).toBeGreaterThan(POSITION_HISTORY_PLIES);
  expect(positionPrefixes(shuffle)).toEqual([
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - ", "rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - ",
    "rnbqkb1r/pppppppp/5n2/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - ", "rnbqkb1r/pppppppp/5n2/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - ",
  ]);
  expect([...positionHistory([...shuffle.slice(0, 43), { ...shuffle[43], san: "h6" }], other("a", "1. Nf3 Nf6 2. Ng1 Ng8"), "WHITE").keys()]).toEqual([]);
});
