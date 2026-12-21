import { describe, expect, it } from "vitest";
import { playLine } from "@/lib/analysis/lines";
import { reviewMark, winChanceLoss } from "@/lib/analysis/marks";
import type { ReviewAnalysis } from "@/lib/analysis/review";
import type { NormalizedEvaluation } from "@/types/analysis";

const cp = (value: number): NormalizedEvaluation => ({ perspective: "WHITE", score: { kind: "cp", value, bound: "exact" }, depth: 12, pv: [] });
const mate = (winner: "WHITE" | "BLACK", value: number): NormalizedEvaluation => ({ perspective: "WHITE", score: { kind: "mate", value, winner, bound: "exact" }, depth: 12, pv: [] });
const analysis = (before: NormalizedEvaluation | null, after: NormalizedEvaluation | null, extra: Partial<ReviewAnalysis> = {}): ReviewAnalysis => ({
  before, after, quality: "normal", reason: "cp_loss", cpLoss: 0, bestMoveSan: "Nf3", pvSan: [], runId: "run", analyzedAt: "2026-01-01T00:00:00.000Z", ...extra,
});
const mark = (color: "WHITE" | "BLACK", before: number, after: number, san = "e4") => reviewMark({ san, color, analysis: analysis(cp(before), cp(after)) });

describe("review marks", () => {
  it("judges a move by the winning chances it gives up, not by centipawns", () => {
    // 138 centipawns, but still completely winning: the real 23. Bxh6 that used to be shown as a blunder.
    expect(mark("WHITE", 787, 649)).toBe("good");
    // The same 138 centipawns from a level position cost far more.
    expect(mark("WHITE", 40, -98)).toBe("mistake");
    expect(mark("WHITE", 30, 25)).toBe("excellent");
    expect(mark("WHITE", 100, 30)).toBe("inaccuracy");
    expect(mark("WHITE", 412, 48)).toBe("blunder");
  });

  it("measures the loss from the mover's side and never rewards a search disagreement", () => {
    expect(mark("BLACK", -412, -48)).toBe("blunder");
    expect(mark("BLACK", 30, 110)).toBe("inaccuracy");
    expect(mark("WHITE", 0, 80)).toBe("excellent");
    expect(winChanceLoss("WHITE", { before: cp(0), after: cp(80) })).toBe(0);
    expect(winChanceLoss("BLACK", { before: cp(0), after: null })).toBeNull();
  });

  it("calls the engine's own move best whatever the two searches say about it", () => {
    expect(mark("WHITE", 100, 30, "Nf3")).toBe("best");
    expect(reviewMark({ san: "Nf3+", color: "WHITE", analysis: analysis(cp(100), cp(30), { bestMoveSan: "Nf3", quality: "unknown", reason: "search_disagreement" }) })).toBe("best");
    expect(reviewMark({ san: "Qh4#", color: "BLACK", analysis: analysis(null, mate("BLACK", 0), { bestMoveSan: null, reason: "checkmate" }) })).toBe("best");
    expect(reviewMark({ san: "Kh1", color: "WHITE", analysis: analysis(cp(-300), cp(-900), { bestMoveSan: null, reason: "forced" }) })).toBe("best");
  });

  it("treats mate as a decided game and leaves thin evidence unmarked", () => {
    expect(reviewMark({ san: "e4", color: "WHITE", analysis: analysis(mate("WHITE", 3), cp(900)) })).toBe("excellent");
    expect(reviewMark({ san: "e4", color: "WHITE", analysis: analysis(cp(0), mate("BLACK", 2)) })).toBe("blunder");
    expect(reviewMark({ san: "e4", color: "WHITE", analysis: analysis(cp(0), cp(-500), { quality: "unknown", reason: "shallow_search" }) })).toBeNull();
    expect(reviewMark({ san: "e4", color: "WHITE", analysis: analysis(cp(0), null) })).toBeNull();
    expect(reviewMark({ san: "e4", color: "WHITE", analysis: null })).toBeNull();
    expect(reviewMark({ san: "e4", color: "WHITE" })).toBeNull();
  });
});

describe("engine lines", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  it("replays SAN and UCI moves with the squares and a sentence for each", () => {
    const steps = playLine(start, ["e4", "d7d5", "exd5", "Qxd5", "Nc3", "d5e5", "Be2"]);
    expect(steps.map(step => step.san)).toEqual(["e4", "d5", "exd5", "Qxd5", "Nc3", "Qe5+", "Be2"]);
    expect(steps.map(step => step.uci)).toEqual(["e2e4", "d7d5", "e4d5", "d8d5", "b1c3", "d5e5", "f1e2"]);
    expect(steps[0].description).toBe("The pawn goes to e4.");
    expect(steps[2].description).toBe("The pawn takes the pawn on d5.");
    expect(steps[5].description).toBe("The queen goes to e5 with check.");
    expect(steps[6].fenAfter).toBe("rnb1kbnr/ppp1pppp/8/4q3/8/2N5/PPPPBPPP/R1BQK1NR b KQkq - 3 4");
  });

  it("describes castling, promotion and checkmate", () => {
    expect(playLine("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", ["O-O", "e8c8"]).map(step => step.description)).toEqual(["White castles kingside.", "Black castles queenside."]);
    expect(playLine("7k/P7/8/8/8/8/8/K7 w - - 0 1", ["a7a8q"])[0].description).toBe("The pawn goes to a8 and promotes to a queen with check.");
    expect(playLine(start, ["f3", "e5", "g4", "Qh4#"])[3].description).toBe("Qh4# is checkmate.");
  });

  it("stops at the first move that no longer fits, and at the limit", () => {
    expect(playLine(start, ["e4", "Ke2", "Nf3"]).map(step => step.san)).toEqual(["e4"]);
    expect(playLine(start, ["e4", "e5", "Nf3", "Nc6"], 2)).toHaveLength(2);
    expect(playLine("not a position", ["e4"])).toEqual([]);
    expect(playLine(start, [])).toEqual([]);
  });
});
