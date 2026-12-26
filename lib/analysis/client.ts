import { requireOwnerId } from "@/lib/auth/owner";
import "server-only";
import { getDb } from "@/lib/db/client";
import { readEngineConfig, SINGLE_THREAD } from "@/lib/engine/config";
import { createStockfishSession } from "@/lib/engine/stockfish";
import { analyzeGame } from "./orchestrate";
import { createAnalysisRepository } from "./repository";

export async function analyzeSavedGame(id: string, ownerId: string) {
  return analyzeGame(id, createAnalysisRepository(getDb(), requireOwnerId(ownerId)), () => {
    const config = readEngineConfig(process.env);
    // One engine process serves the whole game; analyzeGame closes it.
    return { engine: createStockfishSession(config), configuration: {
      engine: "Stockfish", adapterVersion: 1, depth: config.depth,
      moveTimeMs: config.moveTimeMs ?? null, timeoutMs: config.timeoutMs,
      ...SINGLE_THREAD, multiPv: 1,
    } };
  });
}
