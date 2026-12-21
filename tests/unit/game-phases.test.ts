import { expect, it } from "vitest";
import { phaseSpans } from "@/lib/analysis/phases";

const full = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const rooks = "r3k2r/8/8/8/8/8/8/R3K2R w - - 0 30";
const promoted = "r3k2r/8/8/8/8/8/8/QQ2K2R w - - 0 40";
const moves = (...fens: [number, string][]) => fens.flatMap(([count, fenBefore], group) =>
  Array.from({ length: count }, () => ({ fenBefore, group }))).map((move, index) => ({ ply: index + 1, fenBefore: move.fenBefore }));

it("cuts a game into opening, middlegame and endgame by move number and material", () => {
  expect(phaseSpans(moves([30, full], [6, rooks]))).toEqual([
    { phase: "opening", first: 0, last: 23 },
    { phase: "middlegame", first: 24, last: 29 },
    { phase: "endgame", first: 30, last: 35 },
  ]);
});

it("leaves out a phase the game never reached", () => {
  expect(phaseSpans(moves([10, full]))).toEqual([{ phase: "opening", first: 0, last: 9 }]);
  // Heavy early trades: straight from the opening into an endgame.
  expect(phaseSpans(moves([8, full], [4, rooks])).map(span => span.phase)).toEqual(["opening", "endgame"]);
  expect(phaseSpans([])).toEqual([]);
});

it("keeps an endgame an endgame after a promotion", () => {
  expect(phaseSpans(moves([26, full], [4, rooks], [4, promoted]))).toEqual([
    { phase: "opening", first: 0, last: 23 },
    { phase: "middlegame", first: 24, last: 25 },
    { phase: "endgame", first: 26, last: 33 },
  ]);
});
