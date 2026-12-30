import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { afterEach, expect, it, vi } from "vitest";
import { Chess } from "chess.js";
import { createMaia } from "@/lib/engine/maia";
import { createStockfish, createStockfishPool, createStockfishSession } from "@/lib/engine/stockfish";
import { parseInfo, parseBestMove } from "@/lib/engine/protocol";
import { readEngineConfig, readReviewProcesses, readSearchResources } from "@/lib/engine/config";

const fen = new Chess().fen();
const config = { path: "/test/stockfish", depth: 12, timeoutMs: 100 };
function processFixture(output = "info depth 12 score cp 30 pv e2e4 e7e5\nbestmove e2e4\n", options: { hang?: boolean; noQuit?: boolean; noInit?: boolean; exit?: boolean; stoppable?: boolean } = {}) {
  const child = new EventEmitter() as ChildProcessWithoutNullStreams;
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const commands: string[] = [];
  const close = () => child.emit("close", 0, null);
  const stdin = new Writable({ write(chunk, _encoding, done) {
    const command = chunk.toString().trim(); commands.push(command);
    queueMicrotask(() => {
      if (command === "uci" && !options.noInit) { stdout.write("uci"); stdout.write("ok\r\n"); }
      if (command === "isready") stdout.write("readyok\n");
      if (command.startsWith("go") && options.exit) close();
      else if (command.startsWith("go") && !options.hang) {
        // All protocol output is deliberately fragmented.
        for (const character of output) stdout.write(character);
      }
      if (command === "stop" && options.stoppable) stdout.write("bestmove e2e4\n");
      if (command === "quit" && !options.noQuit) close();
    });
    done();
  } });
  Object.assign(child, { stdin, stdout, stderr, kill: vi.fn(() => { close(); return true; }), unref: vi.fn() });
  return { child, commands, start: vi.fn(() => child) };
}
afterEach(() => vi.useRealTimers());
it("handles fragmented protocol, returns cp/PV and closes all streams/listeners", async () => {
  const fixture = processFixture();
  expect(await createStockfish(config, fixture.start).analyze(fen)).toEqual({ perspective: "WHITE", bestMove: "e2e4", evaluation: { depth: 12, score: { kind: "cp", value: 30, bound: "exact" }, pv: ["e2e4", "e7e5"] } });
  expect(fixture.commands).toEqual(["uci", "setoption name Threads value 1", "setoption name Hash value 16", "setoption name MultiPV value 1", "setoption name Skill Level value 20", "ucinewgame", "isready", `position fen ${fen}`, "go depth 12", "stop", "quit"]);
  expect(fixture.child.stdout.destroyed).toBe(true);
  expect(fixture.child.stdin.destroyed).toBe(true);
  expect(fixture.child.listenerCount("close")).toBe(0);
  expect(fixture.child.kill).not.toHaveBeenCalled();
});
it("preserves Black perspective and a negative mate bound in timed mode", async () => {
  const board = new Chess(); board.move("e4");
  const fixture = processFixture("info depth 8 score mate -3 upperbound pv e7e5\nbestmove e7e5 ponder g1f3\n");
  const result = await createStockfish({ ...config, moveTimeMs: 10 }, fixture.start).analyze(board.fen());
  expect(result).toMatchObject({ perspective: "BLACK", evaluation: { score: { kind: "mate", value: -3, bound: "upper" } } });
  expect(fixture.commands).toContain("go movetime 10");
});
it("limits a search by nodes in place of the depth and reports its last fully searched line", async () => {
  // As Stockfish ends a node-limited search: inside an iteration, on a move that so far has only a bound for a score.
  const fixture = processFixture("info depth 20 score cp 26 nodes 792623 pv g1f3 d7d5 d2d4\ninfo depth 21 score cp 25 lowerbound nodes 1000043 pv e2e4 e7e5\nbestmove e2e4 ponder e7e5\n");
  expect(await createStockfish({ ...config, nodes: 1_000_000 }, fixture.start).analyze(fen)).toEqual({ perspective: "WHITE", bestMove: "g1f3", evaluation: { depth: 20, score: { kind: "cp", value: 26, bound: "exact" }, pv: ["g1f3", "d7d5", "d2d4"] } });
  expect(fixture.commands).toContain("go nodes 1000000");
  expect(fixture.commands.some(command => command.startsWith("go depth"))).toBe(false);
});
it("keeps the engine's own move when a node-limited search ends on a fully searched line", async () => {
  const fixture = processFixture("info depth 27 score cp 30 pv g1f3 d7d5\ninfo depth 28 score cp 31 pv e2e4 e7e5\nbestmove e2e4\n");
  expect(await createStockfish({ ...config, nodes: 1000 }, fixture.start).analyze(fen)).toMatchObject({ bestMove: "e2e4", evaluation: { depth: 28, score: { value: 31, bound: "exact" } } });
});
it("leaves a bounded last line as it is in a search without a node limit", async () => {
  const fixture = processFixture("info depth 20 score cp 26 pv g1f3 d7d5\ninfo depth 21 score cp 25 lowerbound pv e2e4 e7e5\nbestmove e2e4\n");
  expect(await createStockfish({ ...config, moveTimeMs: 10 }, fixture.start).analyze(fen)).toMatchObject({ bestMove: "e2e4", evaluation: { depth: 21, score: { bound: "lower" } } });
});
it.each([
  ["7k/6Q1/6K1/8/8/8/8/8 b - - 0 1", "mate 0"],
  ["7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", "cp 0"],
])("handles terminal positions without fabricated moves (%#)", async (position, score) => {
  const fixture = processFixture(`info depth 0 score ${score}\nbestmove (none)\n`);
  expect(await createStockfish(config, fixture.start).analyze(position)).toMatchObject({ bestMove: null, evaluation: { depth: 0, pv: [] } });
});
it("keeps missing evaluations explicit", async () => {
  const fixture = processFixture("info string hello\nbestmove e2e4\n");
  expect(await createStockfish(config, fixture.start).analyze(fen)).toMatchObject({ evaluation: null });
});
it.each(["info depth 2 score cp nope\n", "info depth 2 score cp 3 pv e2e5\n", "bestmove nonsense\n", "bestmove 0000\n", "bestmove e2e5\n"])("rejects malformed/illegal output and cleans up (%#)", async output => {
  const fixture = processFixture(output);
  await expect(createStockfish(config, fixture.start).analyze(fen)).rejects.toHaveProperty("code", "PROTOCOL");
  expect(fixture.commands).toContain("quit");
  expect(fixture.child.stdout.destroyed).toBe(true);
});
it.each([false, true])("bounds search and initialization, kills an unresponsive process (%#)", async noInit => {
  vi.useFakeTimers();
  const fixture = processFixture("", { hang: true, noQuit: true, noInit });
  const pending = createStockfish(config, fixture.start).analyze(fen);
  const assertion = expect(pending).rejects.toHaveProperty("code", "TIMEOUT");
  await vi.advanceTimersByTimeAsync(5500);
  await assertion;
  expect(fixture.child.kill).toHaveBeenCalledWith("SIGKILL");
  expect(fixture.child.stdout.destroyed).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
it("detects an early engine exit", async () => {
  const fixture = processFixture("", { exit: true });
  await expect(createStockfish(config, fixture.start).analyze(fen)).rejects.toHaveProperty("code", "EXITED");
  expect(fixture.child.stdout.destroyed).toBe(true);
});
it("sanitizes spawn errors and cleans up failed processes", async () => {
  const fixture = processFixture("", { noInit: true });
  const pending = createStockfish(config, fixture.start).analyze(fen);
  fixture.child.emit("error", new Error("private executable path"));
  await expect(pending).rejects.toMatchObject({ code: "UNAVAILABLE", message: expect.not.stringContaining("private") });
  expect(fixture.child.stdout.destroyed).toBe(true);
});
it("validates FEN before spawning", async () => {
  const fixture = processFixture();
  await expect(createStockfish(config, fixture.start).analyze(`${fen}\nquit`)).rejects.toHaveProperty("code", "INVALID_FEN");
  expect(fixture.start).not.toHaveBeenCalled();
});
it("retains score bounds, promotions and ignores secondary variations", () => {
  expect(parseInfo("info depth 9 score cp -30 lowerbound pv a7a8q")).toMatchObject({ score: { value: -30, bound: "lower" }, pv: ["a7a8q"] });
  expect(parseInfo("info depth 9 multipv 2 score cp 10 pv e2e4")).toBeNull();
  expect(parseBestMove("bestmove 0000")).toBeNull();
  expect(() => parseInfo("info depth 9 score cp 1 lowerbound upperbound")).toThrow();
});
it.each([
  {}, { STOCKFISH_PATH: "stockfish" }, { STOCKFISH_PATH: "/bin/stockfish", STOCKFISH_DEPTH: "0" },
  { STOCKFISH_PATH: "/bin/stockfish", STOCKFISH_DEPTH: "31" },
  { STOCKFISH_PATH: "/bin/stockfish", STOCKFISH_DEPTH: "1.5" },
  { STOCKFISH_PATH: "/bin/stockfish", STOCKFISH_MOVETIME_MS: "-1" },
  { STOCKFISH_PATH: "/bin/stockfish", STOCKFISH_MOVETIME_MS: "30000" },
  { STOCKFISH_PATH: "/bin/stockfish", STOCKFISH_TIMEOUT_MS: "NaN" },
  { STOCKFISH_PATH: "/bin/stockfish", STOCKFISH_NODES: "999" },
  { STOCKFISH_PATH: "/bin/stockfish", STOCKFISH_NODES: "100000001" },
  { STOCKFISH_PATH: "/bin/stockfish", STOCKFISH_NODES: "1e6.5" },
  { STOCKFISH_PATH: "/bin/stockfish", STOCKFISH_NODES: "1000000", STOCKFISH_MOVETIME_MS: "1000" },
])("rejects invalid configuration (%#)", env => expect(() => readEngineConfig(env)).toThrow());
it("reads the node limit of a review from the environment, with none by default", () => {
  expect(readEngineConfig({ STOCKFISH_PATH: "/bin/stockfish", STOCKFISH_NODES: "1000000", STOCKFISH_DEPTH: "18" })).toMatchObject({ nodes: 1_000_000, depth: 18 });
  expect(readEngineConfig({ STOCKFISH_PATH: "/bin/stockfish", STOCKFISH_NODES: "" }).nodes).toBeUndefined();
});
it("force-closes an engine that completes analysis but ignores quit", async () => {
  vi.useFakeTimers();
  const fixture = processFixture(undefined, { noQuit: true });
  const pending = createStockfish(config, fixture.start).analyze(fen);
  await vi.advanceTimersByTimeAsync(300);
  expect(await pending).toHaveProperty("bestMove", "e2e4");
  expect(fixture.child.kill).toHaveBeenCalledWith("SIGKILL");
  expect(vi.getTimerCount()).toBe(0);
});
it("bounds cleanup even when the process never reports close", async () => {
  vi.useFakeTimers();
  const fixture = processFixture("", { noInit: true, noQuit: true });
  fixture.child.kill = vi.fn(() => false);
  const assertion = expect(createStockfish(config, fixture.start).analyze(fen)).rejects.toHaveProperty("code", "TIMEOUT");
  await vi.advanceTimersByTimeAsync(7000);
  await assertion;
  expect(fixture.child.unref).toHaveBeenCalled();
  expect(fixture.child.stdout.destroyed).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
it("rejects oversized unterminated output", async () => {
  const fixture = processFixture("", { noInit: true });
  const pending = createStockfish(config, fixture.start).analyze(fen);
  fixture.child.stdout.emit("data", "x".repeat(1_000_001));
  await expect(pending).rejects.toHaveProperty("code", "PROTOCOL");
});
it("sanitizes synchronous spawn failure", async () => {
  await expect(createStockfish(config, () => { throw new Error("private path"); }).analyze(fen)).rejects.toMatchObject({ code: "UNAVAILABLE", message: expect.not.stringContaining("private") });
});
it("cleans up on a stream failure", async () => {
  const fixture = processFixture("", { noInit: true });
  const pending = createStockfish(config, fixture.start).analyze(fen);
  fixture.child.stdout.emit("error", new Error("private pipe error"));
  await expect(pending).rejects.toHaveProperty("code", "UNAVAILABLE");
  expect(fixture.child.stdout.destroyed).toBe(true);
});
it("collects ranked MultiPV lines without replacing the best evaluation with the runner-up", async () => {
  const fixture = processFixture("info depth 14 multipv 1 score cp 250 pv e2e4\ninfo depth 14 multipv 2 score cp 20 pv d2d4\nbestmove e2e4\n");
  const result = await createStockfish({ ...config, multiPv: 2 }, fixture.start).analyze(fen);
  expect(fixture.commands).toContain("setoption name MultiPV value 2");
  expect(result.evaluation?.score.value).toBe(250);
  expect(result.variations?.map(line => line.pv[0])).toEqual(["e2e4", "d2d4"]);
});
it("validates secondary MultiPV continuations too", async () => {
  const fixture = processFixture("info depth 14 multipv 1 score cp 250 pv e2e4\ninfo depth 14 multipv 2 score cp 20 pv d2d5\nbestmove e2e4\n");
  await expect(createStockfish({ ...config, multiPv: 2 }, fixture.start).analyze(fen)).rejects.toHaveProperty("code", "PROTOCOL");
});
it("streams coherent top-three iterations and fills an unfinished depth from the one before", async () => {
  const fixture = processFixture("info depth 10 multipv 1 score cp 30 pv e2e4 e7e5\ninfo depth 10 multipv 2 score cp 20 pv d2d4 d7d5\ninfo depth 10 multipv 3 score cp 10 pv g1f3 g8f6\ninfo depth 11 multipv 1 score cp 35 pv e2e4 e7e5\nbestmove e2e4\n");
  const progress = vi.fn();
  const result = await createStockfish({ ...config, multiPv: 3 }, fixture.start).analyze(fen, { onProgress: progress });
  expect(result.variations?.map(line => line.depth)).toEqual([11, 10, 10]);
  expect(result.variations?.map(line => line.pv[0])).toEqual(["e2e4", "d2d4", "g1f3"]);
  expect(progress).toHaveBeenCalledTimes(4);
  expect(progress.mock.calls.at(-1)?.[0].variations?.map((line: { depth: number }) => line.depth)).toEqual([11, 10, 10]);
  expect(fixture.commands).toContain("setoption name MultiPV value 3");
});
it("handles fewer legal roots and validates third-ranked continuations", async () => {
  const oneMove = "r7/8/8/8/8/2k5/8/K7 w - - 0 1";
  expect(new Chess(oneMove).moves()).toHaveLength(1);
  const fixture = processFixture("info depth 7 multipv 1 score cp -500 pv a1b1\nbestmove a1b1\n");
  expect((await createStockfish({ ...config, multiPv: 3 }, fixture.start).analyze(oneMove)).variations).toHaveLength(1);
  const bad = processFixture("info depth 7 multipv 1 score cp 30 pv e2e4\ninfo depth 7 multipv 2 score cp 20 pv d2d4\ninfo depth 7 multipv 3 score cp 10 pv g1g4\nbestmove e2e4\n");
  await expect(createStockfish({ ...config, multiPv: 3 }, bad.start).analyze(fen)).rejects.toHaveProperty("code", "PROTOCOL");
});
it("aborts an active process and removes its abort listener after cleanup", async () => {
  const fixture = processFixture("", { hang: true });
  const controller = new AbortController();
  const remove = vi.spyOn(controller.signal, "removeEventListener");
  const pending = createStockfish(config, fixture.start).analyze(fen, { signal: controller.signal });
  const assertion = expect(pending).rejects.toHaveProperty("code", "CANCELLED");
  controller.abort(); await assertion;
  expect(fixture.commands).toContain("quit");
  expect(fixture.child.stdout.destroyed).toBe(true);
  expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  const cancelled = processFixture();
  await expect(createStockfish(config, cancelled.start).analyze(fen, { signal: controller.signal })).rejects.toHaveProperty("code", "CANCELLED");
  expect(cancelled.start).not.toHaveBeenCalled();
});
it("preserves validated move history in the UCI position command", async () => {
  const board = new Chess(); board.move("e4");
  const fixture = processFixture("info depth 12 score cp 10 pv e7e5\nbestmove e7e5\n");
  await createStockfish(config, fixture.start).analyze(board.fen(), { history: { startFen: fen, moves: ["e2e4"] } });
  expect(fixture.commands).toContain(`position fen ${fen} moves e2e4`);
  const invalid = processFixture();
  await expect(createStockfish(config, invalid.start).analyze(board.fen(), { history: { startFen: fen, moves: ["d2d4"] } })).rejects.toHaveProperty("code", "INVALID_FEN");
  expect(invalid.start).not.toHaveBeenCalled();
});
it("keeps final candidates consistent with a changed engine best move", async () => {
  const fixture = processFixture("info depth 10 multipv 1 score cp 30 pv e2e4\ninfo depth 10 multipv 2 score cp 20 pv d2d4\ninfo depth 10 multipv 3 score cp 10 pv g1f3\ninfo depth 11 multipv 1 score cp 35 pv d2d4\nbestmove d2d4\n");
  const result = await createStockfish({ ...config, multiPv: 3 }, fixture.start).analyze(fen);
  expect(result.bestMove).toBe("d2d4");
  // The new first choice leads; the other two keep their lines from the finished depth, best first.
  expect(result.variations?.map(line => [line.pv[0], line.depth])).toEqual([["d2d4", 11], ["e2e4", 10], ["g1f3", 10]]);
});
it("keeps a candidate's full line when the search stops on a bare score bound", async () => {
  // Stockfish stopped while re-searching its second and third lines: one failed low with two moves, one was not reached.
  const fixture = processFixture("info depth 10 multipv 1 score cp 30 pv e2e4 e7e5 g1f3\ninfo depth 10 multipv 2 score cp 25 pv d2d4 d7d5 c2c4\ninfo depth 10 multipv 3 score cp 10 pv g1f3 g8f6 d2d4\n"
    + "info depth 11 multipv 1 score cp 35 pv e2e4 e7e5 g1f3 b8c6\ninfo depth 11 multipv 2 score cp 12 upperbound pv d2d4 d7d5\ninfo depth 10 multipv 3 score cp 10 pv g1f3 g8f6 d2d4\nbestmove e2e4\n");
  const result = await createStockfish({ ...config, multiPv: 3 }, fixture.start).analyze(fen);
  expect(result.variations).toEqual([
    { depth: 11, score: { kind: "cp", value: 35, bound: "exact" }, pv: ["e2e4", "e7e5", "g1f3", "b8c6"] },
    { depth: 10, score: { kind: "cp", value: 25, bound: "exact" }, pv: ["d2d4", "d7d5", "c2c4"] },
    { depth: 10, score: { kind: "cp", value: 10, bound: "exact" }, pv: ["g1f3", "g8f6", "d2d4"] },
  ]);
  // A bound with nothing fuller behind it is still reported as it is.
  const first = processFixture("info depth 9 multipv 1 score cp 30 pv e2e4\ninfo depth 9 multipv 2 score cp 12 lowerbound pv d2d4\nbestmove e2e4\n");
  expect((await createStockfish({ ...config, multiPv: 2 }, first.start).analyze(fen)).variations?.[1]).toMatchObject({ score: { bound: "lower" }, pv: ["d2d4"] });
});
it.each([0, 5, 10, 20])("sets Stockfish skill %s without changing analysis defaults", async skillLevel => {
  const fixture = processFixture(); await createStockfish({ ...config, skillLevel }, fixture.start).analyze(fen);
  expect(fixture.commands).toContain(`setoption name Skill Level value ${skillLevel}`);
});
it.each([-1,21,1.5,NaN])("rejects invalid skill %s", skillLevel => {
  expect(() => createStockfish({ ...config, skillLevel })).toThrow("Skill level");
});

it("keeps one process for a session, starts every position from a new game and closes on request", async () => {
  const fixture = processFixture();
  const session = createStockfishSession(config, fixture.start);
  const [first, second] = await Promise.all([session.analyze(fen), session.analyze(fen)]);
  expect(first).toEqual(second);
  expect(first).toMatchObject({ bestMove: "e2e4", evaluation: { depth: 12 } });
  expect(fixture.start).toHaveBeenCalledTimes(1);
  expect(fixture.commands).toEqual(["uci", "setoption name Threads value 1", "setoption name Hash value 16", "setoption name MultiPV value 1", "setoption name Skill Level value 20",
    "ucinewgame", "isready", `position fen ${fen}`, "go depth 12", "ucinewgame", "isready", `position fen ${fen}`, "go depth 12"]);
  expect(fixture.child.stdout.destroyed).toBe(false);
  await session.close();
  expect(fixture.commands.slice(-2)).toEqual(["stop", "quit"]);
  expect(fixture.child.stdout.destroyed).toBe(true);
  expect(fixture.child.listenerCount("close")).toBe(0);
  await expect(session.analyze(fen)).rejects.toHaveProperty("code", "CANCELLED");
  expect(fixture.start).toHaveBeenCalledTimes(1);
});
it("replaces a session process after a failed search or an idle exit", async () => {
  const fixtures = [processFixture("bestmove e2e5\n"), processFixture(), processFixture()];
  const start = vi.fn(() => fixtures[start.mock.calls.length - 1].child);
  const session = createStockfishSession(config, start);
  await expect(session.analyze(fen)).rejects.toHaveProperty("code", "PROTOCOL");
  expect(fixtures[0].child.stdout.destroyed).toBe(true);
  expect(await session.analyze(fen)).toHaveProperty("bestMove", "e2e4");
  fixtures[1].child.emit("close", 1, null);
  expect(fixtures[1].child.stdout.destroyed).toBe(true);
  expect(await session.analyze(fen)).toHaveProperty("bestMove", "e2e4");
  expect(start).toHaveBeenCalledTimes(3);
  await session.close();
  expect(fixtures[2].child.stdout.destroyed).toBe(true);
});
it("ends a running session search on close and validates positions without a process", async () => {
  const fixture = processFixture("", { hang: true });
  const session = createStockfishSession(config, fixture.start);
  await expect(session.analyze(`${fen}\nquit`)).rejects.toHaveProperty("code", "INVALID_FEN");
  expect(fixture.start).not.toHaveBeenCalled();
  const assertion = expect(session.analyze(fen)).rejects.toHaveProperty("code", "CANCELLED");
  await vi.waitFor(() => expect(fixture.commands).toContain("go depth 12"));
  await session.close();
  await assertion;
  expect(fixture.commands).toContain("quit");
  expect(fixture.child.stdout.destroyed).toBe(true);
});
it("searches as many positions at once as a session has processes and makes the others wait", async () => {
  const fixtures = [processFixture("", { hang: true }), processFixture("", { hang: true })];
  const start = vi.fn(() => fixtures[start.mock.calls.length - 1].child);
  const searching = () => fixtures.map(fixture => fixture.commands.filter(command => command === "go depth 12").length);
  // The first search stays open across both waits below.
  const session = createStockfishSession({ ...config, timeoutMs: 5000 }, start, 2);
  const searches = [session.analyze(fen), session.analyze(fen), session.analyze(fen)];
  await vi.waitFor(() => expect(searching()).toEqual([1, 1]));
  const finish = (fixture: typeof fixtures[number]) => (fixture.child.stdout as PassThrough).write("info depth 12 score cp 30 pv e2e4 e7e5\nbestmove e2e4\n");
  // The third position goes to whichever process comes free first.
  finish(fixtures[1]);
  await vi.waitFor(() => expect(searching()).toEqual([1, 2]));
  fixtures.forEach(finish);
  const results = await Promise.all(searches);
  expect(results).toEqual([results[0], results[0], results[0]]);
  expect(results[0]).toMatchObject({ bestMove: "e2e4", evaluation: { depth: 12 } });
  expect(start).toHaveBeenCalledTimes(2);
  await session.close();
  for (const fixture of fixtures) {
    expect(fixture.commands.slice(-2)).toEqual(["stop", "quit"]);
    expect(fixture.child.stdout.destroyed).toBe(true);
  }
  await expect(session.analyze(fen)).rejects.toHaveProperty("code", "CANCELLED");
});
it("keeps searches made one after another on one process of a session with several", async () => {
  const fixture = processFixture();
  const session = createStockfishSession(config, fixture.start, 3);
  for (let search = 0; search < 3; search++) expect(await session.analyze(fen)).toHaveProperty("bestMove", "e2e4");
  expect(fixture.start).toHaveBeenCalledTimes(1);
  await session.close();
});
it("cancels the positions still waiting when a session with several processes closes", async () => {
  const fixtures = [processFixture("", { hang: true }), processFixture("", { hang: true })];
  const start = vi.fn(() => fixtures[start.mock.calls.length - 1].child);
  const session = createStockfishSession(config, start, 2);
  const assertions = [0, 1, 2, 3].map(() => expect(session.analyze(fen)).rejects.toHaveProperty("code", "CANCELLED"));
  await vi.waitFor(() => expect(fixtures.every(fixture => fixture.commands.includes("go depth 12"))).toBe(true));
  await session.close();
  await Promise.all(assertions);
  expect(start).toHaveBeenCalledTimes(2);
  for (const fixture of fixtures) expect(fixture.child.stdout.destroyed).toBe(true);
});
it("keeps a pooled process between requests and sends only the options that changed", async () => {
  const fixture = processFixture();
  const pool = createStockfishPool(fixture.start);
  expect(await pool.engine(config).analyze(fen)).toHaveProperty("bestMove", "e2e4");
  expect(fixture.commands.slice(-2)).toEqual([`position fen ${fen}`, "go depth 12"]);
  expect(fixture.child.stdout.destroyed).toBe(false);
  const sent = fixture.commands.length;
  expect(await pool.engine({ ...config, skillLevel: 5, moveTimeMs: 50 }).analyze(fen)).toHaveProperty("bestMove", "e2e4");
  expect(fixture.commands.slice(sent)).toEqual(["setoption name Skill Level value 5", "ucinewgame", "isready", `position fen ${fen}`, "go movetime 50"]);
  expect(fixture.start).toHaveBeenCalledTimes(1);
  await pool.close();
  expect(fixture.commands.slice(-2)).toEqual(["stop", "quit"]);
  expect(fixture.child.stdout.destroyed).toBe(true);
});
it("stops a cancelled pooled search and keeps its process for the next request", async () => {
  const behaviour = { hang: true, stoppable: true };
  const fixture = processFixture(undefined, behaviour);
  const pool = createStockfishPool(fixture.start);
  const controller = new AbortController();
  const assertion = expect(pool.engine(config).analyze(fen, { signal: controller.signal })).rejects.toHaveProperty("code", "CANCELLED");
  await vi.waitFor(() => expect(fixture.commands).toContain("go depth 12"));
  controller.abort(); await assertion;
  expect(fixture.commands).toContain("stop");
  expect(fixture.commands).not.toContain("quit");
  behaviour.hang = false;
  expect(await pool.engine(config).analyze(fen)).toHaveProperty("bestMove", "e2e4");
  expect(fixture.start).toHaveBeenCalledTimes(1);
  await pool.close();
});
it("ends a pooled process that ignores stop, fails or stays idle, and starts another", async () => {
  vi.useFakeTimers();
  const fixtures = [processFixture("", { hang: true }), processFixture("bestmove e2e5\n"), processFixture(), processFixture()];
  const start = vi.fn(() => fixtures[start.mock.calls.length - 1].child);
  const pool = createStockfishPool(start, 60_000);
  const controller = new AbortController();
  const cancelled = expect(pool.engine(config).analyze(fen, { signal: controller.signal })).rejects.toHaveProperty("code", "CANCELLED");
  await vi.advanceTimersByTimeAsync(10);
  controller.abort();
  await vi.advanceTimersByTimeAsync(1000);
  await cancelled;
  expect(fixtures[0].child.stdout.destroyed).toBe(true);
  await expect(pool.engine(config).analyze(fen)).rejects.toHaveProperty("code", "PROTOCOL");
  expect(fixtures[1].child.stdout.destroyed).toBe(true);
  expect(await pool.engine(config).analyze(fen)).toHaveProperty("bestMove", "e2e4");
  await vi.advanceTimersByTimeAsync(59_000);
  expect(fixtures[2].child.stdout.destroyed).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  expect(fixtures[2].commands).toContain("quit");
  expect(fixtures[2].child.stdout.destroyed).toBe(true);
  expect(await pool.engine(config).analyze(fen)).toHaveProperty("bestMove", "e2e4");
  expect(start).toHaveBeenCalledTimes(4);
  await pool.close();
  expect(vi.getTimerCount()).toBe(0);
});
it("gives concurrent pooled requests their own processes and keeps at most two idle", async () => {
  const fixtures = [processFixture(), processFixture(), processFixture()];
  const start = vi.fn(() => fixtures[start.mock.calls.length - 1].child);
  const pool = createStockfishPool(start);
  await Promise.all(fixtures.map(() => pool.engine(config).analyze(fen)));
  expect(start).toHaveBeenCalledTimes(3);
  await vi.waitFor(() => expect(fixtures.filter(fixture => fixture.child.stdout.destroyed)).toHaveLength(1));
  await pool.close();
  expect(fixtures.every(fixture => fixture.child.stdout.destroyed)).toBe(true);
});
it("gives a lone pooled search every configured thread and settles two at half each", async () => {
  const behaviour = { hang: true, stoppable: true };
  const fixtures = [processFixture(undefined, behaviour), processFixture(undefined, behaviour)];
  const start = vi.fn(() => fixtures[start.mock.calls.length - 1].child);
  const pool = createStockfishPool(start, undefined, { threads: 4, hashMb: 256 });
  const threads = (fixture: typeof fixtures[number]) => fixture.commands.filter(command => command.startsWith("setoption name Threads")).map(command => Number(command.split(" ").at(-1)));
  // Starts a search that runs until it is stopped; stopping hands its process back to the pool.
  const search = async (fixture: typeof fixtures[number]) => {
    const controller = new AbortController(), searched = fixture.commands.filter(command => command === "go depth 12").length;
    const cancelled = expect(pool.engine({ ...config, timeoutMs: 5000 }).analyze(fen, { signal: controller.signal })).rejects.toHaveProperty("code", "CANCELLED");
    await vi.waitFor(() => expect(fixture.commands.filter(command => command === "go depth 12")).toHaveLength(searched + 1));
    return async () => { controller.abort(); await cancelled; };
  };
  const stopFirst = await search(fixtures[0]);
  expect(fixtures[0].commands).toContain("setoption name Hash value 256");
  // Every thread is taken, so the second search starts with one.
  const stopSecond = await search(fixtures[1]);
  expect([threads(fixtures[0]), threads(fixtures[1])]).toEqual([[4], [1]]);
  await stopFirst();
  const stopThird = await search(fixtures[0]);
  await stopSecond();
  const stopFourth = await search(fixtures[1]);
  expect([threads(fixtures[0]), threads(fixtures[1])]).toEqual([[4, 2], [1, 2]]);
  await stopThird(); await stopFourth();
  behaviour.hang = false;
  await pool.engine(config).analyze(fen);
  expect(threads(fixtures[1])).toEqual([1, 2, 4]);
  expect(start).toHaveBeenCalledTimes(2);
  await pool.close();
});
it("reads threads and hash for the analysis board and play, one thread and 16 MB unless set", () => {
  expect(readSearchResources({})).toEqual({ threads: 1, hashMb: 16 });
  expect(readSearchResources({ STOCKFISH_THREADS: "", STOCKFISH_HASH_MB: "" })).toEqual({ threads: 1, hashMb: 16 });
  expect(readSearchResources({ STOCKFISH_THREADS: "4", STOCKFISH_HASH_MB: "256" })).toEqual({ threads: 4, hashMb: 256 });
  for (const env of [{ STOCKFISH_THREADS: "0" }, { STOCKFISH_THREADS: "65" }, { STOCKFISH_THREADS: "2.5" }, { STOCKFISH_HASH_MB: "0" }, { STOCKFISH_HASH_MB: "4097" }, { STOCKFISH_HASH_MB: "big" }]) {
    expect(() => readSearchResources(env)).toThrow("must be an integer");
  }
});
it("reads how many positions a review searches at once, one unless set", () => {
  expect(readReviewProcesses({})).toBe(1);
  expect(readReviewProcesses({ STOCKFISH_REVIEW_PROCESSES: "" })).toBe(1);
  expect(readReviewProcesses({ STOCKFISH_REVIEW_PROCESSES: "3" })).toBe(3);
  for (const value of ["0", "17", "1.5", "many"]) expect(() => readReviewProcesses({ STOCKFISH_REVIEW_PROCESSES: value })).toThrow("must be an integer");
});

it("runs Maia with rating, history and sampling while discarding compatibility scores", async () => {
  const fixture = processFixture();
  const engine = createMaia("/test/maia3-5m", 1300, fixture.start);
  expect(await engine.analyze(fen, { history: { startFen: fen, moves: [] } })).toEqual({ perspective: "WHITE", bestMove: "e2e4", evaluation: null });
  expect(fixture.start).toHaveBeenCalledWith("/test/maia3-5m", ["--use-uci-history", "--local-files-only", "--device", "cpu", "--seed", expect.stringMatching(/^\d+$/)]);
  expect(fixture.commands).toContain("setoption name Elo value 1300");
  expect(fixture.commands).toContain("setoption name Temperature value 1");
  expect(fixture.commands).toContain("go nodes 1");
  expect(fixture.commands).not.toContain("setoption name Skill Level value 5");
  expect(fixture.child.stdout.destroyed).toBe(true);
});
it("rejects unsafe Maia paths, invalid ratings and illegal engine replies", async () => {
  for (const path of ["", "relative/maia", "/maia\nquit"]) expect(() => createMaia(path, 1300)).toThrow();
  for (const rating of [599, 2601, 1300.5, NaN]) expect(() => createMaia("/test/maia", rating)).toThrow();
  const fixture = processFixture("bestmove e2e5\n");
  await expect(createMaia("/test/maia", 1300, fixture.start).analyze(fen)).rejects.toMatchObject({ code: "PROTOCOL" });
});
it("cancels Maia during model initialization and terminates its process", async () => {
  const fixture = processFixture("", { noInit: true });
  const controller = new AbortController();
  const reply = createMaia("/test/maia", 1300, fixture.start).analyze(fen, { signal: controller.signal });
  controller.abort();
  await expect(reply).rejects.toMatchObject({ code: "CANCELLED" });
  expect(fixture.commands).toContain("quit");
});
