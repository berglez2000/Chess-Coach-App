import type { ChessEngine, EngineSession } from "@/types/engine";
import { validateEngineConfig, type EngineConfig } from "./config";
import { createUciEngine, createUciPool, createUciSession, type StartProcess, type UciProfile } from "./uci";

function profile(settings: EngineConfig): UciProfile {
  return {
    name: "Stockfish", initializationMs: 5000,
    // Full strength is level 20. It is always stated, because a kept process remembers the level of its last search.
    options: { Threads: 1, Hash: 16, MultiPV: settings.multiPv ?? 1, "Skill Level": settings.skillLevel ?? 20 },
    go: settings.moveTimeMs === undefined ? `go depth ${settings.depth}` : `go movetime ${settings.moveTimeMs}`,
  };
}
export function createStockfish(config: EngineConfig, start?: StartProcess): ChessEngine {
  const settings = validateEngineConfig(config);
  return createUciEngine(settings, profile(settings), start);
}
/** Keeps one process for a run of positions, such as a game review. The caller closes it. */
export function createStockfishSession(config: EngineConfig, start?: StartProcess): EngineSession {
  const settings = validateEngineConfig(config);
  return createUciSession(settings, profile(settings), start);
}

/** Stockfish processes kept running between requests; each search may use its own settings. */
export function createStockfishPool(start?: StartProcess, idleMs?: number) {
  const pool = createUciPool(start, idleMs);
  return {
    engine(config: EngineConfig): ChessEngine {
      const settings = validateEngineConfig(config);
      return pool.engine(settings, profile(settings));
    },
    close: pool.close,
  };
}
// Shared by every request of this server; globalThis keeps it across development reloads.
const shared = globalThis as unknown as { chessCoachStockfish?: ReturnType<typeof createStockfishPool> };
/** For requests that answer a person: searches on a process kept running between requests, so none waits for Stockfish to start. */
export function createWarmStockfish(config: EngineConfig): ChessEngine {
  return (shared.chessCoachStockfish ??= createStockfishPool()).engine(config);
}
/** Closes the idle processes of createWarmStockfish, for scripts that must exit. */
export async function closeWarmStockfish() {
  await shared.chessCoachStockfish?.close();
}
