import { Chess, DEFAULT_POSITION } from "chess.js";
import { expect, it } from "vitest";
import { material } from "@/lib/chess/material";

const none = { p: 0, n: 0, b: 0, r: 0, q: 0 };
function after(moves: string, startFen = DEFAULT_POSITION) {
  const chess = new Chess(startFen);
  for (const move of moves.split(" ")) chess.move(move);
  return material(chess.fen(), startFen);
}

it("starts level with nothing captured", () => {
  expect(material(DEFAULT_POSITION)).toEqual({ captured: { WHITE: none, BLACK: none }, advantage: 0 });
});

it("lists each player's captures and the balance in points", () => {
  // An even trade of a pawn and a bishop each.
  expect(after("e4 d5 exd5 Nf6 Bb5+ Bd7 Bxd7+ Nbxd7 d6 exd6")).toEqual({
    captured: { WHITE: { ...none, p: 1, b: 1 }, BLACK: { ...none, p: 1, b: 1 } }, advantage: 0,
  });
  // Black's queen takes two pawns and is lost.
  expect(after("e4 d5 exd5 Qxd5 Nc3 Qxg2 Bxg2")).toEqual({
    captured: { WHITE: { ...none, p: 1, q: 1 }, BLACK: { ...none, p: 2 } }, advantage: 8,
  });
  expect(after("e4 d5 Nc3 dxe4 Nxe4 Qd5 d3 Qxe4+").advantage).toBe(-3);
});

it("counts a pawn captured en passant", () => {
  expect(after("e4 a6 e5 d5 exd6").captured).toEqual({ WHITE: { ...none, p: 1 }, BLACK: none });
});

it("does not count a promoted pawn as captured", () => {
  const promoted = after("a8=Q+", "7k/P7/8/8/8/8/8/K7 w - - 0 41");
  expect(promoted).toEqual({ captured: { WHITE: none, BLACK: none }, advantage: 9 });
  // A full game: White has promoted to a second queen and lost two other pawns.
  expect(material("rnb1kbnr/pp2pppp/8/8/8/8/2PPPPPP/RNBQKBQR w KQkq - 0 12").captured.BLACK).toEqual({ ...none, p: 1, n: 1 });
});

it("measures captures from a custom starting position", () => {
  const start = "7k/8/8/8/8/8/r7/KR6 w - - 0 1";
  expect(material(start, start)).toEqual({ captured: { WHITE: none, BLACK: none }, advantage: 0 });
  expect(after("Kxa2", start)).toEqual({ captured: { WHITE: { ...none, r: 1 }, BLACK: none }, advantage: 5 });
});
