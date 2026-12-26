import type { ChessEngine, EngineSession } from "@/types/engine";
import { validateEngineConfig, type EngineConfig } from "./config";
import { createUciEngine, createUciSession, type StartProcess, type UciProfile } from "./uci";

function profile(settings: EngineConfig): UciProfile {
  return {
    name: "Stockfish", initializationMs: 5000,
    options: ["setoption name Threads value 1", "setoption name Hash value 16", `setoption name MultiPV value ${settings.multiPv ?? 1}`,
      ...(settings.skillLevel === undefined ? [] : [`setoption name Skill Level value ${settings.skillLevel}`])],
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
