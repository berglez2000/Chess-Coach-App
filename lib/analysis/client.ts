import { requireOwnerId } from "@/lib/auth/owner";
import "server-only";
import { getDb } from "@/lib/db/client";
import { readEngineConfig, readReviewProcesses, SINGLE_THREAD } from "@/lib/engine/config";
import { createStockfishSession } from "@/lib/engine/stockfish";
import { analyzeGame } from "./orchestrate";
import { createAnalysisRepository } from "./repository";

/** The depth a review searches every position to, or null when it is limited by time or the engine is not set up. */
export function reviewDepth(): number | null {
  try {
    const config = readEngineConfig(process.env);
    return config.moveTimeMs === undefined ? config.depth : null;
  } catch { return null; }
}

/** Reviews a saved game. With `again`, a finished review is run again and its engine results and coaching are replaced. */
export async function analyzeSavedGame(id: string, ownerId: string, again = false) {
  return analyzeGame(id, createAnalysisRepository(getDb(), requireOwnerId(ownerId), again), () => {
    const config = readEngineConfig(process.env);
    // The same engine processes serve the whole game, one unless STOCKFISH_REVIEW_PROCESSES asks for more; analyzeGame closes them.
    return { engine: createStockfishSession(config, undefined, readReviewProcesses(process.env)), configuration: {
      engine: "Stockfish", adapterVersion: 1, depth: config.depth,
      moveTimeMs: config.moveTimeMs ?? null, timeoutMs: config.timeoutMs,
      ...SINGLE_THREAD, multiPv: 1,
    } };
  });
}
