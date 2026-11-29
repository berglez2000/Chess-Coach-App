import { expect, it } from "vitest";
import { gameAccuracy, moveAccuracy, winPercent, type AccuracyMove } from "@/lib/analysis/accuracy";
import type { NormalizedEvaluation } from "@/types/analysis";

const cp = (value: number): NormalizedEvaluation => ({ perspective: "WHITE", score: { kind: "cp", value, bound: "exact" }, depth: 12, pv: [] });
const mate = (value: number, winner: "WHITE" | "BLACK"): NormalizedEvaluation => ({ perspective: "WHITE", score: { kind: "mate", value, winner, bound: "exact" }, depth: 12, pv: [] });
/** Builds a White-first game from the evaluation of each position, the starting position included. */
function gameOf(positions: NormalizedEvaluation[]): AccuracyMove[] {
  return positions.slice(1).map((after, index) => ({ color: index % 2 === 0 ? "WHITE" : "BLACK", analysis: { before: positions[index], after } }));
}

it("converts evaluations to White's winning chances", () => {
  expect(winPercent(cp(0))).toBe(50);
  expect(winPercent(cp(100))).toBeCloseTo(59.1026, 4);
  expect(winPercent(cp(-300))).toBeCloseTo(24.8874, 4);
  // Scores beyond the ceiling, and every mate, count as the ceiling.
  expect(winPercent(cp(5000))).toBeCloseTo(97.5447, 4);
  expect(winPercent(mate(3, "WHITE"))).toBe(winPercent(cp(1000)));
  expect(winPercent(mate(-2, "BLACK"))).toBe(winPercent(cp(-1000)));
  // Mate zero is the delivered checkmate: its sign is lost, so the winner decides.
  expect(winPercent(mate(0, "BLACK"))).toBe(winPercent(cp(-1000)));
});

it("rates a move by the winning chances it gave up", () => {
  expect(moveAccuracy(50, 50)).toBe(100);
  expect(moveAccuracy(40, 55)).toBe(100);
  expect(moveAccuracy(50, 40)).toBeCloseTo(64.5798, 4);
  expect(moveAccuracy(90, 10)).toBeCloseTo(1.0002, 4);
  expect(moveAccuracy(100, 0)).toBe(0);
});

it("rates each player over a short game", () => {
  const result = gameAccuracy(gameOf([20, 30, 25, -150, -140, -400, -380].map(cp)));
  expect(result.WHITE).toBeCloseTo(52.1657, 4);
  expect(result.BLACK).toBeCloseTo(97.6816, 4);
});

it("widens the volatility window in a longer game", () => {
  const positions = [0, 116, 62, -83, -106, 26, 120, 38, -99, -91, 50, 118, 13, -111, -73, 73, 111, -13, -118, -50, 92, 99, -38, -120, -26, 106, 382, 238, 184, 300, 416, 362, 217, -506, 326, 420, 338, 201, 209, 351, 418];
  const result = gameAccuracy(gameOf(positions.map(cp)));
  expect(result.WHITE).toBeCloseTo(66.8594, 4);
  expect(result.BLACK).toBeCloseTo(60.4561, 4);
});

it("gives 100 to both players when neither loses winning chances", () => {
  expect(gameAccuracy(gameOf([30, 30, 30, 30, 30].map(cp)))).toEqual({ WHITE: 100, BLACK: 100 });
});

it("charges the player who allows mate, not the one who delivers it", () => {
  const result = gameAccuracy(gameOf([cp(0), cp(0), mate(1, "WHITE"), mate(0, "WHITE")]));
  expect(result.WHITE).toBe(100);
  expect(result.BLACK).toBeLessThan(30);
});

it("skips moves without evaluations and reports null for a player with none", () => {
  expect(gameAccuracy([])).toEqual({ WHITE: null, BLACK: null });
  const moves = gameOf([0, 0, -300, -300].map(cp));
  moves[1] = { color: "BLACK", analysis: { before: cp(0), after: null } };
  const result = gameAccuracy(moves);
  expect(result.BLACK).toBeNull();
  // White's first and third moves kept the evaluation of their own stored positions.
  expect(result.WHITE).toBe(100);
  expect(gameAccuracy([{ color: "WHITE", analysis: null }, { color: "BLACK" }])).toEqual({ WHITE: null, BLACK: null });
});
