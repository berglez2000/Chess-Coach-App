import { requireOwnerId } from "@/lib/auth/owner";
import "server-only";
import { getDb } from "@/lib/db/client";
import { readEngineConfig, readReviewProcesses, SINGLE_THREAD } from "@/lib/engine/config";
import { createStockfishSession } from "@/lib/engine/stockfish";
import { analyzeGame } from "./orchestrate";
import { createAnalysisRepository } from "./repository";

/** What ends each search of a review now: a number of nodes, or else a depth. Both are null when it is a time limit or the engine is not set up. */
export function reviewLimit(): { depth: number | null; nodes: number | null } {
  try {
    const config = readEngineConfig(process.env);
    return { nodes: config.nodes ?? null, depth: config.nodes === undefined && config.moveTimeMs === undefined ? config.depth : null };
  } catch { return { depth: null, nodes: null }; }
}

/** Reviews a saved game. With `again`, a finished review is run again and its engine results and coaching are replaced. */
export async function analyzeSavedGame(id: string, ownerId: string, again = false) {
  return analyzeGame(id, createAnalysisRepository(getDb(), requireOwnerId(ownerId), again), () => {
    const config = readEngineConfig(process.env);
    // The same engine processes serve the whole game, one unless STOCKFISH_REVIEW_PROCESSES asks for more; analyzeGame closes them.
    return { engine: createStockfishSession(config, undefined, readReviewProcesses(process.env)), configuration: {
      engine: "Stockfish", adapterVersion: 1, depth: config.depth, nodes: config.nodes ?? null,
      moveTimeMs: config.moveTimeMs ?? null, timeoutMs: config.timeoutMs,
      ...SINGLE_THREAD, multiPv: 1,
    } };
  });
}
