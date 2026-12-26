import { loadEnvConfig } from "@next/env";
import { readEngineConfig, readSearchResources } from "../lib/engine/config";
import { closeWarmStockfish, createStockfish, createWarmStockfish } from "../lib/engine/stockfish";
import { DIFFICULTIES } from "../lib/play/contract";
import { SEARCH_PRESETS } from "../lib/position-analysis/contract";

// After 1. e4 e5 2. Nf3 Nc6.
const FEN = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3";
const RUNS = 3;

/** Times what a person waits for, the analysis board's first lines and a reply in play: a new engine process per request against a kept one. */
async function main() {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
  const { path } = readEngineConfig(process.env), { threads, hashMb } = readSearchResources(process.env);
  const quick = SEARCH_PRESETS.quick.milliseconds, easy = DIFFICULTIES.easy;
  const analysis = { path, depth: 30, moveTimeMs: quick, timeoutMs: quick + 5000, multiPv: 3 as const };
  const play = { path, depth: 30, moveTimeMs: easy.milliseconds, timeoutMs: easy.milliseconds + 5000, skillLevel: easy.skillLevel };
  const range = (values: number[]) => `${(Math.min(...values) / 1000).toFixed(3)}–${(Math.max(...values) / 1000).toFixed(3)} s`;
  const measure = async (label: string, create: typeof createStockfish) => {
    const lines: number[] = [], replies: number[] = [];
    for (let run = 0; run < RUNS; run++) {
      let started = performance.now(), first = 0;
      await create(analysis).analyze(FEN, { onProgress: () => { first ||= performance.now() - started; } });
      lines.push(first);
      started = performance.now();
      await create(play).analyze(FEN);
      replies.push(performance.now() - started);
    }
    console.log(`${label.padEnd(26)}${range(lines).padEnd(20)}${range(replies)}`);
  };
  console.log(`Stockfish at ${path}`);
  console.log(`Analysis board: 3 lines, ${quick} ms search. Play: easy, ${easy.milliseconds} ms search. ${RUNS} runs each.`);
  console.log(`A new process searches with 1 thread and 16 MB hash, the kept process with ${threads} and ${hashMb} MB (STOCKFISH_THREADS, STOCKFISH_HASH_MB).\n`);
  console.log(`${"".padEnd(26)}${"First lines after".padEnd(20)}Play reply after`);
  await measure("New process per request", createStockfish);
  try {
    // The first request starts the kept process; the ones after it are measured.
    await createWarmStockfish(play).analyze(FEN);
    await measure("Kept process", createWarmStockfish);
  } finally { await closeWarmStockfish(); }
}
main().catch(error => {
  console.error(`Request benchmark failed: ${error instanceof Error ? error.message : "unexpected error."}`);
  process.exitCode = 1;
});
