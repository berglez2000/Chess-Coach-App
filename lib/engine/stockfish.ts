import type { ChessEngine, EngineSession } from "@/types/engine";
import { readSearchResources, SINGLE_THREAD, validateEngineConfig, type EngineConfig, type SearchResources } from "./config";
import { createUciEngine, createUciPool, createUciSession, type StartProcess, type UciProfile } from "./uci";

function profile(settings: EngineConfig, { threads, hashMb }: SearchResources = SINGLE_THREAD): UciProfile {
  return {
    name: "Stockfish", initializationMs: 5000,
    // Full strength is level 20. It is always stated, because a kept process remembers the level of its last search.
    options: { Threads: threads, Hash: hashMb, MultiPV: settings.multiPv ?? 1, "Skill Level": settings.skillLevel ?? 20 },
    go: settings.moveTimeMs !== undefined ? `go movetime ${settings.moveTimeMs}` : settings.nodes !== undefined ? `go nodes ${settings.nodes}` : `go depth ${settings.depth}`,
  };
}
export function createStockfish(config: EngineConfig, start?: StartProcess): ChessEngine {
  const settings = validateEngineConfig(config);
  return createUciEngine(settings, profile(settings), start);
}
/**
 * Keeps one process for a run of positions, such as a game review. The caller closes it.
 * With more `processes`, that many positions are searched at once, each still with one thread and its own hash.
 */
export function createStockfishSession(config: EngineConfig, start?: StartProcess, processes?: number): EngineSession {
  const settings = validateEngineConfig(config);
  return createUciSession(settings, profile(settings), start, processes);
}

/**
 * Stockfish processes kept running between requests; each search may use its own settings.
 * The searches running at one time share `resources.threads`: one alone has them all, and two settle at half each.
 */
export function createStockfishPool(start?: StartProcess, idleMs?: number, resources: SearchResources = SINGLE_THREAD) {
  const pool = createUciPool(start, idleMs);
  let searches = 0, held = 0;
  return {
    engine(config: EngineConfig): ChessEngine {
      const settings = validateEngineConfig(config);
      return {
        async analyze(fen, options) {
          // An equal share for each running search, never more than are free, and at least one.
          const threads = Math.max(1, Math.min(Math.floor(resources.threads / (searches + 1)), resources.threads - held));
          searches++; held += threads;
          try { return await pool.engine(settings, profile(settings, { ...resources, threads })).analyze(fen, options); }
          finally { searches--; held -= threads; }
        },
      };
    },
    close: pool.close,
  };
}
// Shared by every request of this server; globalThis keeps it across development reloads.
const shared = globalThis as unknown as { chessCoachStockfish?: ReturnType<typeof createStockfishPool> };
/**
 * For requests that answer a person: searches on a process kept running between requests, so none waits for Stockfish to start.
 * These searches use the threads and hash of STOCKFISH_THREADS and STOCKFISH_HASH_MB, read when the first one starts.
 */
export function createWarmStockfish(config: EngineConfig): ChessEngine {
  return (shared.chessCoachStockfish ??= createStockfishPool(undefined, undefined, readSearchResources(process.env))).engine(config);
}
/** Closes the idle processes of createWarmStockfish, for scripts that must exit. */
export async function closeWarmStockfish() {
  await shared.chessCoachStockfish?.close();
}
