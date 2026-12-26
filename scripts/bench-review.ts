import { loadEnvConfig } from "@next/env";
import { Chess } from "chess.js";
import { readEngineConfig } from "../lib/engine/config";
import { createStockfish, createStockfishSession } from "../lib/engine/stockfish";
import type { ChessEngine } from "../types/engine";

// Morphy against the Duke of Brunswick and Count Isouard, Paris 1858.
const GAME = "e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#";

/** Times the engine work of a game review: a new process for every position against one process for the game. */
async function main() {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
  const config = readEngineConfig(process.env);
  const board = new Chess();
  const positions = [board.fen()];
  // A review does not search a finished game's last position.
  for (const move of GAME.split(" ")) { board.move(move); if (!board.isGameOver()) positions.push(board.fen()); }
  const review = async (label: string, engine: ChessEngine) => {
    const started = performance.now();
    const results = [];
    try { for (const fen of positions) results.push(await engine.analyze(fen)); }
    finally { await engine.close?.(); }
    const seconds = (performance.now() - started) / 1000;
    console.log(`${label.padEnd(24)} ${seconds.toFixed(2).padStart(6)} s  ${(seconds / positions.length).toFixed(3)} s per position`);
    return { seconds, results: JSON.stringify(results) };
  };
  console.log(`Stockfish at ${config.path}`);
  console.log(`${positions.length} positions, ${config.moveTimeMs === undefined ? `depth ${config.depth}` : `${config.moveTimeMs} ms each`}\n`);
  const isolated = await review("Process per position", createStockfish(config));
  const session = await review("One process", createStockfishSession(config));
  console.log(`\nOne process is ${(isolated.seconds / session.seconds).toFixed(1)} times as fast.`);
  // Timed searches stop at different depths from run to run, so only depth-limited results can be compared.
  if (config.moveTimeMs === undefined && isolated.results !== session.results) throw new Error("the two runs returned different results.");
  if (config.moveTimeMs === undefined) console.log("Both runs returned the same moves, scores and lines.");
}
main().catch(error => {
  console.error(`Review benchmark failed: ${error instanceof Error ? error.message : "unexpected error."}`);
  process.exitCode = 1;
});
