import { Chess, DEFAULT_POSITION } from "chess.js";
import { expect, it } from "vitest";
import { playLine } from "@/lib/analysis/lines";
import { positionResult } from "@/lib/position-analysis/contract";
import { candidateSteps, gapToBest, lineStart, movePrefix, planMoves, sharedPlan } from "@/lib/position-analysis/plan";

const evaluation = (value: number) => ({ perspective: "WHITE" as const, score: { kind: "cp" as const, value, bound: "exact" as const }, depth: 18, pv: [] });
const mate = (value: number, winner: "WHITE" | "BLACK") => ({ perspective: "WHITE" as const, score: { kind: "mate" as const, value, winner, bound: "exact" as const }, depth: 18, pv: [] });
const line = (moves: string) => playLine(DEFAULT_POSITION, moves.split(" "), 24);

it("numbers a line from the position it starts in, whoever moves first", () => {
  const white = lineStart("r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/R3KB1R w KQ - 3 13");
  expect(white).toEqual({ number: 13, white: true });
  expect([0, 1, 2, 3].map(index => movePrefix(white, index))).toEqual(["13.", null, "14.", null]);
  const board = new Chess(); board.move("e4");
  const black = lineStart(board.fen());
  expect(black).toEqual({ number: 1, white: false });
  expect([0, 1, 2, 3].map(index => movePrefix(black, index))).toEqual(["1…", "2.", null, "3."]);
});

it("replays a candidate on the board and picks out the mover's own moves as its plan", () => {
  const result = positionResult(DEFAULT_POSITION, { perspective: "WHITE", bestMove: "e2e4", evaluation: null,
    variations: [{ depth: 18, score: { kind: "cp", value: 30, bound: "exact" }, pv: ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "b5a4", "g8f6", "e1g1", "f8e7"] }] });
  const steps = candidateSteps(result.fen, result.candidates[0]);
  expect(steps.map(step => step.san)).toEqual(["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6", "O-O", "Be7"]);
  expect(new Chess(steps.at(-1)!.fenAfter).turn()).toBe("w");
  expect(planMoves(steps).map(step => step.uci)).toEqual(["e2e4", "g1f3", "f1b5", "b5a4"]);
  expect(planMoves(steps, 2).map(step => step.san)).toEqual(["e4", "Nf3"]);
});

it("measures the gap to the first choice from the mover's side", () => {
  expect(gapToBest(evaluation(267), evaluation(258), true).pawns).toBeCloseTo(0.09);
  expect(gapToBest(evaluation(267), evaluation(258), true).chances).toBeLessThan(2);
  // For Black the lower score is the better one.
  expect(gapToBest(evaluation(-120), evaluation(40), false).pawns).toBeCloseTo(1.6);
  expect(gapToBest(evaluation(-120), evaluation(40), false).chances).toBeGreaterThan(10);
  // A mate has no pawn count, only chances.
  const forced = gapToBest(mate(3, "WHITE"), evaluation(150), true);
  expect(forced.pawns).toBeNull(); expect(forced.chances).toBeGreaterThan(2);
});

it("recognises a line that reaches the same position by another move order", () => {
  expect(sharedPlan(line("Nf3 d5 d4 Nf6 c4 e6"), line("d4 d5 Nf3 Nf6 c4 e6"))).toEqual({ kind: "transposition" });
});

it("names the moves two lines have in common when the side to move repeats them", () => {
  // Both develop the knight and the bishop to the same squares, behind a different pawn and against different replies.
  expect(sharedPlan(line("d4 d5 Nf3 e6 Bf4 c5 e3 Nc6"), line("d3 Nf6 Nf3 g6 Bf4 Bg7 Nbd2 O-O"))).toEqual({ kind: "moves", moves: ["Nf3", "Bf4"] });
  // One shared move is not a shared plan.
  expect(sharedPlan(line("e4 e5 Nf3 Nc6 Bb5 a6"), line("d4 d5 c4 e6 Nf3 Nf6"))).toBeNull();
  expect(sharedPlan(line("e4 c5"), line("d4 d5"))).toBeNull();
});
