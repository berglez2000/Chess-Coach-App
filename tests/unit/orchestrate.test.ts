import { expect, it, vi } from "vitest";
import { variationToSan, analyzeGame, type AnalysisRepository } from "@/lib/analysis/orchestrate";
import { Chess } from "chess.js";
it("derives sequential SAN including castling and promotions", () => {
  expect(variationToSan(new Chess().fen(), ["e2e4", "e7e5", "g1f3", "b8c6", "f1e2", "g8f6", "e1g1"])).toEqual(["e4", "e5", "Nf3", "Nc6", "Be2", "Nf6", "O-O"]);
  expect(variationToSan("7k/P7/8/8/8/8/8/7K w - - 0 1", ["a7a8q"])).toEqual(["a8=Q+"]);
  expect(() => variationToSan(new Chess().fen(), ["e2e4", "e7e4"])).toThrow();
});
it("reports failure to persist failure status safely", async () => {
  const repository: AnalysisRepository = { load: vi.fn().mockResolvedValue({ initialFen: new Chess().fen(), moves: [] }), claim: vi.fn().mockResolvedValue(true), save: vi.fn(), complete: vi.fn(), fail: vi.fn().mockRejectedValue(new Error("secret DB")) };
  expect(await analyzeGame("id", repository, () => { throw new Error("secret config"); })).toEqual({ status: "FAILED", code: "STORAGE_FAILED", message: "Could not record analysis status. Check the database connection before retrying." });
});
it("closes the engine after a completed and after a failed review", async () => {
  const board = new Chess(); const fenBefore = board.fen(); const move = board.move("e4");
  const saved = { id: "move", ply: 1, moveNumber: 1, color: "WHITE" as const, san: move.san, uci: move.lan, fenBefore, fenAfter: board.fen() };
  const repository: AnalysisRepository = { load: vi.fn().mockResolvedValue({ initialFen: fenBefore, moves: [saved] }), claim: vi.fn().mockResolvedValue(true), save: vi.fn(), complete: vi.fn(), fail: vi.fn() };
  const configuration = { engine: "Stockfish", adapterVersion: 1, depth: 12, moveTimeMs: null, timeoutMs: 30000, threads: 1, hashMb: 16, multiPv: 1 } as const;
  const analyze = vi.fn(async (fen: string) => {
    const best = new Chess(fen).moves({ verbose: true })[0].lan;
    return { perspective: fen.includes(" w ") ? "WHITE" as const : "BLACK" as const, bestMove: best, evaluation: { depth: 12, score: { kind: "cp" as const, value: 25, bound: "exact" as const }, pv: [best] } };
  });
  const close = vi.fn(async () => {});
  expect(await analyzeGame("id", repository, () => ({ engine: { analyze, close }, configuration }))).toEqual({ status: "ENGINE_COMPLETED", analyzedMoves: 1 });
  expect(close).toHaveBeenCalledTimes(1);
  analyze.mockRejectedValueOnce(new Error("engine failure"));
  expect(await analyzeGame("id", repository, () => ({ engine: { analyze, close }, configuration }))).toHaveProperty("status", "FAILED");
  expect(close).toHaveBeenCalledTimes(2);
});
