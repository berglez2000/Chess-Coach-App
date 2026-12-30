import { isAbsolute } from "node:path";
import { EngineError } from "./error";

export interface EngineConfig {
  path: string;
  depth: number;
  /** Ends every search after this many positions, in place of the depth. Not together with a move time. */
  nodes?: number;
  moveTimeMs?: number;
  timeoutMs: number;
  multiPv?: 1 | 2 | 3;
  skillLevel?: number;
}
export interface SearchResources { threads: number; hashMb: number }
/** What reviews and puzzle searches always use, so their results can be reproduced. */
export const SINGLE_THREAD = { threads: 1, hashMb: 16 } as const;
export function validateEngineConfig(config: EngineConfig): EngineConfig {
  if (config.skillLevel !== undefined && (!Number.isInteger(config.skillLevel) || config.skillLevel < 0 || config.skillLevel > 20)) throw new EngineError("CONFIG", "Skill level must be an integer from 0 to 20.");
  if (config.multiPv !== undefined && config.multiPv !== 1 && config.multiPv !== 2 && config.multiPv !== 3) throw new EngineError("CONFIG", "MultiPV must be 1, 2, or 3.");
  if (!config.path || !isAbsolute(config.path) || /[\r\n\0]/.test(config.path)) {
    throw new EngineError("CONFIG", "Set STOCKFISH_PATH to the absolute path of the Stockfish executable.");
  }
  for (const [name, value, min, max] of [
    ["depth", config.depth, 1, 30], ["timeout", config.timeoutMs, 100, 120_000],
    ["move time", config.moveTimeMs ?? 100, 10, 30_000], ["nodes", config.nodes ?? 1000, 1000, 100_000_000],
  ] as const) {
    if (!Number.isInteger(value) || value < min || value > max) throw new EngineError("CONFIG", `Stockfish ${name} must be an integer from ${min} to ${max}.`);
  }
  if (config.moveTimeMs !== undefined && config.timeoutMs <= config.moveTimeMs) throw new EngineError("CONFIG", "Stockfish timeout must exceed move time.");
  if (config.moveTimeMs !== undefined && config.nodes !== undefined) throw new EngineError("CONFIG", "Set a Stockfish node limit or a move time, not both.");
  return { ...config };
}
export function readEngineConfig(env: Record<string, string | undefined>): EngineConfig {
  return validateEngineConfig({
    path: env.STOCKFISH_PATH ?? "",
    depth: Number(env.STOCKFISH_DEPTH || 12),
    nodes: env.STOCKFISH_NODES ? Number(env.STOCKFISH_NODES) : undefined,
    moveTimeMs: env.STOCKFISH_MOVETIME_MS ? Number(env.STOCKFISH_MOVETIME_MS) : undefined,
    timeoutMs: Number(env.STOCKFISH_TIMEOUT_MS || 30_000),
  });
}
/** How many positions a game review searches at one time, each on its own process with one thread. */
export function readReviewProcesses(env: Record<string, string | undefined>): number {
  const processes = Number(env.STOCKFISH_REVIEW_PROCESSES || 1);
  if (!Number.isInteger(processes) || processes < 1 || processes > 16) throw new EngineError("CONFIG", "Stockfish review processes must be an integer from 1 to 16.");
  return processes;
}
/** Threads and hash for the searches that answer a person: the analysis board and play. */
export function readSearchResources(env: Record<string, string | undefined>): SearchResources {
  const resources = { threads: Number(env.STOCKFISH_THREADS || SINGLE_THREAD.threads), hashMb: Number(env.STOCKFISH_HASH_MB || SINGLE_THREAD.hashMb) };
  for (const [name, value, max] of [["threads", resources.threads, 64], ["hash", resources.hashMb, 4096]] as const) {
    if (!Number.isInteger(value) || value < 1 || value > max) throw new EngineError("CONFIG", `Stockfish ${name} must be an integer from 1 to ${max}.`);
  }
  return resources;
}
