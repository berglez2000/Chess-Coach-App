import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { loadEnvConfig } from "@next/env";
import { readEngineConfig } from "../lib/engine/config";

const POSITIONS = [
  ["Opening", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"],
  ["Middlegame", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQ - 0 1"],
  ["Endgame", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1"],
] as const;

/** Measures search speed in nodes per second. Defaults match the app's engine: one thread, 16 MB hash. */
async function main() {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
  const { values } = parseArgs({ options: { threads: { type: "string", default: "1" }, hash: { type: "string", default: "16" }, movetime: { type: "string", default: "3000" } } });
  const setting = (name: keyof typeof values, min: number, max: number) => {
    const value = Number(values[name]);
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(`--${name} must be an integer from ${min} to ${max}.`);
    return value;
  };
  const threads = setting("threads", 1, cpus().length), hash = setting("hash", 1, 65_536), moveTimeMs = setting("movetime", 100, 60_000);
  const { path } = readEngineConfig(process.env);

  const child = spawn(path, [], { shell: false, stdio: "pipe" });
  child.on("error", () => {}); child.stdin.on("error", () => {}); child.stderr.resume();
  const deadline = setTimeout(() => child.kill("SIGKILL"), 10_000 + POSITIONS.length * (moveTimeMs + 5000));
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const send = (command: string) => child.stdin.write(`${command}\n`);
  const until = async (done: (line: string) => boolean, seen?: (line: string) => void) => {
    for (;;) {
      const next = await lines.next();
      if (next.done) throw new Error("Stockfish exited before finishing. Check STOCKFISH_PATH and engine availability.");
      const line = next.value.trim();
      seen?.(line);
      if (done(line)) return;
    }
  };
  try {
    let name = "Stockfish";
    send("uci");
    await until(line => line === "uciok", line => { if (line.startsWith("id name ")) name = line.slice(8); });
    send(`setoption name Threads value ${threads}`); send(`setoption name Hash value ${hash}`);
    console.log(`${name} at ${path}`);
    console.log(`Threads ${threads}, Hash ${hash} MB, ${moveTimeMs} ms per position\n`);

    let totalNodes = 0, totalMs = 0;
    for (const [label, fen] of POSITIONS) {
      // A new game clears the hash table, so each position is measured from cold.
      send("ucinewgame"); send("isready");
      await until(line => line === "readyok");
      let last = "";
      send(`position fen ${fen}`); send(`go movetime ${moveTimeMs}`);
      await until(line => line.startsWith("bestmove"), line => { if (line.startsWith("info ") && line.includes(" nps ")) last = line; });
      const tokens = last.split(/\s+/);
      const value = (key: string) => Number(tokens[tokens.indexOf(key) + 1]);
      const nodes = value("nodes"), ms = value("time");
      if (!Number.isFinite(nodes) || !Number.isFinite(ms) || ms <= 0) throw new Error("Stockfish reported no node count.");
      totalNodes += nodes; totalMs += ms;
      console.log(`${label.padEnd(11)} depth ${String(value("depth")).padStart(2)}  ${nodes.toLocaleString("en-US").padStart(13)} nodes  ${Math.round(nodes / ms * 1000).toLocaleString("en-US").padStart(11)} nps`);
    }
    console.log(`\nAverage: ${Math.round(totalNodes / totalMs * 1000).toLocaleString("en-US")} nodes per second`);
    send("quit");
  } finally {
    clearTimeout(deadline);
    child.stdin.end();
    setTimeout(() => child.kill("SIGKILL"), 500).unref();
  }
}
main().catch(error => {
  console.error(`Engine benchmark failed: ${error instanceof Error ? error.message : "unexpected error."}`);
  process.exitCode = 1;
});
