import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { Chess } from "chess.js";
import type { ChessEngine, EngineInfo, EngineResult, EngineSearchOptions, EngineSession } from "@/types/engine";
import { validateEngineConfig, type EngineConfig } from "./config";
import { EngineError } from "./error";
import { parseBestMove, parseInfo } from "./protocol";

export type StartProcess = (path: string, args?: string[]) => ChildProcessWithoutNullStreams;
const startProcess: StartProcess = (path, args = []) => spawn(path, args, { shell: false, stdio: "pipe" });

export interface UciProfile {
  name: string; args?: string[]; options: Record<string, string | number>; go: string; initializationMs: number; ignoreEvaluation?: boolean;
}

function validPosition(fen: string, history: EngineSearchOptions["history"]): Chess {
  try {
    if (/[\r\n\0]/.test(fen) || fen.trim().split(/\s+/).length !== 6) throw new Error();
    const board = new Chess(fen);
    if (history) {
      const previous = new Chess(history.startFen);
      if (/[\r\n\0]/.test(history.startFen) || history.startFen.trim().split(/\s+/).length !== 6 || history.moves.length > 400) throw new Error();
      for (const move of history.moves) { if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) throw new Error(); previous.move(move); }
      if (previous.fen() !== board.fen()) throw new Error();
    }
    return board;
  } catch { throw new EngineError("INVALID_FEN", "Provide a valid standard-chess FEN."); }
}

/** Turns the output of one search into its result. */
function collectSearch(fen: string, board: Chess, settings: EngineConfig, profile: UciProfile, onProgress: EngineSearchOptions["onProgress"]) {
  let evaluation: EngineInfo | null = null;
  const variations = new Map<number, Map<number, EngineInfo>>();
  // The last fully searched line of each root move.
  const exact = new Map<string, EngineInfo>();
  // The last fully searched first line, whatever its move.
  let finished: EngineInfo | null = null;
  const multi = (settings.multiPv ?? 1) > 1;
  const lineCount = Math.min(settings.multiPv ?? 1, board.moves().length);
  // Scores are the mover's: a mate for the mover beats any pawn count, a mate against is below them all.
  const worth = ({ score }: EngineInfo) => score.kind === "cp" ? score.value : (score.value > 0 ? 1e6 : -1e6) - score.value;
  const snapshot = (bestRoot?: string | null): EngineResult => {
    const groups = [...variations.entries()].sort((a, b) => b[0] - a[0]);
    const [depth, group] = groups.find(([, ranks]) => ranks.has(1) && (!bestRoot || ranks.get(1)?.pv[0] === bestRoot) && new Set([...ranks.values()].map(info => info.pv[0])).size === ranks.size) ?? [];
    let lines: EngineInfo[] = [];
    if (group) for (let rank = 1; rank <= lineCount; rank++) { const info = group.get(rank); if (!info) break; lines.push(info); }
    if (multi && depth !== undefined && lines.length) {
      // A search stopped inside an iteration leaves a line as a bare bound with a move or two, or not reached at all.
      // The iteration before still has those lines in full, so every candidate keeps a whole continuation at its own depth.
      const recent = (info: EngineInfo | undefined) => info && info.depth >= depth - 1 ? info : undefined;
      const settled = lines.map(info => info.score.bound === "exact" ? info : recent(exact.get(info.pv[0])) ?? info);
      const roots = new Set(settled.map(info => info.pv[0]));
      const missing = [...exact.values()].filter(info => !roots.has(info.pv[0]) && recent(info)).sort((a, b) => worth(b) - worth(a)).slice(0, lineCount - settled.length);
      lines = [settled[0], ...[...settled.slice(1), ...missing].sort((a, b) => worth(b) - worth(a))];
    }
    return { perspective: board.turn() === "w" ? "WHITE" : "BLACK", bestMove: lines[0]?.pv[0] ?? null, evaluation: lines[0] ?? evaluation, ...(multi ? { variations: lines } : {}) };
  };
  return {
    info(text: string) {
      if (profile.ignoreEvaluation) return;
      const rank = multi ? Number(/\bmultipv (\d+)\b/.exec(text)?.[1] ?? 1) : 1;
      if (rank < 1 || rank > (settings.multiPv ?? 1)) return;
      const info = parseInfo(text, rank);
      if (!info) return;
      const variation = new Chess(fen);
      try { for (const move of info.pv) variation.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] }); }
      catch { throw new EngineError("PROTOCOL", `${profile.name} returned an illegal principal variation.`); }
      const ranks = variations.get(info.depth) ?? new Map<number, EngineInfo>();
      ranks.set(rank, info); variations.set(info.depth, ranks);
      if (multi && info.score.bound === "exact" && info.pv.length && info.depth >= (exact.get(info.pv[0])?.depth ?? 0)) exact.set(info.pv[0], info);
      // Bound retained depth snapshots; keep only recent search iterations.
      if (variations.size > 32) variations.delete(Math.min(...variations.keys()));
      if (rank === 1) evaluation = info;
      if (rank === 1 && info.score.bound === "exact" && info.pv.length) finished = info;
      onProgress?.(snapshot());
    },
    best(text: string): EngineResult {
      const bestMove = parseBestMove(text);
      const legal = board.moves({ verbose: true }).map(move => move.from + move.to + (move.promotion ?? ""));
      if ((bestMove === null && legal.length > 0) || (bestMove !== null && !legal.includes(bestMove))) throw new EngineError("PROTOCOL", `${profile.name} returned a best move inconsistent with the position.`);
      const result = { ...snapshot(bestMove), bestMove };
      // A node limit mostly ends the search inside an iteration, and the engine's move then comes with a bare bound for a score.
      // The search reports the last line it searched in full instead, so that move, score and continuation belong together.
      if (settings.nodes !== undefined && !multi && finished && result.evaluation?.score.bound !== "exact") return { ...result, bestMove: finished.pv[0], evaluation: finished };
      return result;
    },
  };
}

/** A running engine process. It searches one position at a time, and any failure shuts it down. */
function openProcess(path: string, { name, args, initializationMs }: Pick<UciProfile, "name" | "args" | "initializationMs">, start: StartProcess) {
  let child: ChildProcessWithoutNullStreams;
  try { child = start(path, args); }
  catch { throw new EngineError("UNAVAILABLE", `Could not start ${name}. Check its executable path and permissions.`); }
  let buffer = "";
  let initialized = false;
  // Option values the engine already has; only changes are sent.
  const applied = new Map<string, string | number>();
  let exited = false;
  let failure: EngineError | undefined;
  let ending: Promise<boolean> | undefined;
  let shutDown: (clean: boolean) => void = () => {};
  // The exchange now waiting for engine output.
  let step: { line(text: string): void; reject(error: EngineError): void } | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const send = (command: string) => {
    try { child.stdin.write(`${command}\n`); }
    catch { processError(); }
  };
  /** Shuts the process down once. Resolves false when it would not exit; a waiting exchange is rejected afterwards. */
  const end = (error?: EngineError): Promise<boolean> => {
    if (ending) return ending;
    failure = error;
    clearTimeout(deadline);
    const waiting = step; step = undefined;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    ending = new Promise(resolve => {
      shutDown = clean => {
        clearTimeout(killTimer); clearTimeout(closeTimer);
        child.stdout.off("data", data);
        child.off("error", processError); child.off("close", close);
        child.stdin.destroy(); child.stdout.destroy(); child.stderr.destroy();
        child.stdin.off("error", processError);
        child.stdout.off("error", processError); child.stderr.off("error", processError);
        resolve(clean);
        waiting?.reject(failure ?? new EngineError("EXITED", `${name} exited before completing analysis.`));
      };
    });
    if (exited) shutDown(true);
    else {
      // Keep listeners until close, including asynchronous pipe errors.
      killTimer = setTimeout(() => { if (!exited) child.kill("SIGKILL"); }, 250);
      closeTimer = setTimeout(() => { child.unref(); shutDown(false); }, 1500);
      send("stop"); send("quit");
    }
    return ending;
  };
  const processError = () => { void end(new EngineError("UNAVAILABLE", `${name} could not run. Check its executable path and permissions.`)); };
  const close = () => {
    exited = true;
    if (ending) shutDown(true);
    else void end(new EngineError("EXITED", `${name} exited before completing analysis.`));
  };
  const data = (chunk: Buffer | string) => {
    if (ending) return;
    buffer += chunk.toString();
    if (buffer.length > 1_000_000) { void end(new EngineError("PROTOCOL", `${name} output exceeded the protocol limit.`)); return; }
    const lines = buffer.split("\n"); buffer = lines.pop()!;
    try { for (const text of lines) step?.line(text.trim()); }
    catch (error) { void end(error instanceof EngineError ? error : new EngineError("PROTOCOL", `${name} returned malformed output.`)); }
  };
  /** Sends commands and reads lines until one completes the exchange, within a time limit. */
  const exchange = <T>(limitMs: number, timeout: string, begin: () => void, line: (text: string, done: (value: T) => void) => void) => new Promise<T>((resolve, reject) => {
    if (ending) { void ending.then(() => reject(failure ?? new EngineError("EXITED", `${name} exited before completing analysis.`))); return; }
    step = { reject, line: text => line(text, value => { step = undefined; clearTimeout(deadline); resolve(value); }) };
    deadline = setTimeout(() => { void end(new EngineError("TIMEOUT", timeout)); }, limitMs);
    begin();
  });
  child.on("error", processError); child.once("close", close);
  child.stdin.on("error", processError); child.stdout.on("data", data);
  child.stdout.on("error", processError); child.stderr.on("error", processError);
  child.stderr.resume();
  return {
    get ended() { return ending !== undefined; },
    end,
    /**
     * Every search starts from a new game, so an earlier search on this process cannot change the result.
     * With `reuse`, cancelling a search stops it and leaves the process running for the next one.
     */
    async search(fen: string, board: Chess, settings: EngineConfig, profile: UciProfile, options: EngineSearchOptions, reuse = false): Promise<EngineResult> {
      let searching = false;
      let cancelled = false;
      const abort = () => {
        if (!reuse || !searching) { void end(new EngineError("CANCELLED", "Analysis cancelled.")); return; }
        cancelled = true;
        clearTimeout(deadline);
        deadline = setTimeout(() => { void end(new EngineError("CANCELLED", "Analysis cancelled.")); }, 1000);
        send("stop");
      };
      options.signal?.addEventListener("abort", abort, { once: true });
      try {
        if (options.signal?.aborted) abort();
        const prepare = () => {
          for (const [option, value] of Object.entries(profile.options)) {
            if (applied.get(option) === value) continue;
            applied.set(option, value); send(`setoption name ${option} value ${value}`);
          }
          send("ucinewgame"); send("isready");
        };
        await exchange<void>(initializationMs, `${name} initialization timed out.`, () => { if (initialized) prepare(); else send("uci"); }, (text, done) => {
          if (!initialized && text === "uciok") { initialized = true; prepare(); }
          else if (initialized && text === "readyok") done();
        });
        const collected = collectSearch(fen, board, settings, profile, options.onProgress);
        const result = await exchange<EngineResult | null>(settings.timeoutMs, `${name} analysis timed out. Try a lower search limit.`, () => {
          searching = true;
          send(options.history ? `position fen ${options.history.startFen} moves ${options.history.moves.join(" ")}` : `position fen ${fen}`);
          send(profile.go);
        }, (text, done) => {
          if (text.startsWith("bestmove")) { searching = false; done(cancelled ? null : collected.best(text)); }
          else if (!cancelled) collected.info(text);
        });
        if (!result) throw new EngineError("CANCELLED", "Analysis cancelled.");
        return result;
      } finally { options.signal?.removeEventListener("abort", abort); }
    },
  };
}

/** One isolated process per position. No process state is shared between callers. */
export function createUciEngine(config: EngineConfig, profile: UciProfile, start: StartProcess = startProcess): ChessEngine {
  const settings = validateEngineConfig(config);
  return {
    async analyze(fen, options = {}) {
      const board = validPosition(fen, options.history);
      if (options.signal?.aborted) throw new EngineError("CANCELLED", "Analysis cancelled.");
      const engine = openProcess(settings.path, profile, start);
      const result = await engine.search(fen, board, settings, profile, options);
      if (!await engine.end()) throw new EngineError("EXITED", `${profile.name} did not shut down cleanly.`);
      return result;
    },
  };
}

/**
 * Processes for a run of positions, with the same results as isolated processes. Each searches one position at a time,
 * so up to `processes` positions are searched at once; the others wait their turn. A process starts when a search first needs it.
 * The caller closes the session. A failed search ends its process and the next search starts another.
 */
export function createUciSession(config: EngineConfig, profile: UciProfile, start: StartProcess = startProcess, processes = 1): EngineSession {
  const settings = validateEngineConfig(config);
  const slots = Array.from({ length: processes }, (): { engine?: ReturnType<typeof openProcess> } => ({}));
  const free = [...slots];
  const waiting: ((slot: typeof slots[number]) => void)[] = [];
  let closed = false;
  return {
    async analyze(fen, options = {}) {
      const board = validPosition(fen, options.history);
      const slot = free.shift() ?? await new Promise<typeof slots[number]>(resolve => waiting.push(resolve));
      try {
        if (closed || options.signal?.aborted) throw new EngineError("CANCELLED", "Analysis cancelled.");
        if (!slot.engine || slot.engine.ended) slot.engine = openProcess(settings.path, profile, start);
        return await slot.engine.search(fen, board, settings, profile, options);
      } finally {
        // The longest-waiting search is next. Otherwise the slot goes to the front, so searches made one after another stay on one process.
        const next = waiting.shift();
        if (next) next(slot); else free.unshift(slot);
      }
    },
    async close() {
      closed = true;
      await Promise.all(slots.map(slot => slot.engine?.end(new EngineError("CANCELLED", "Analysis cancelled."))));
    },
  };
}

/**
 * Engine processes kept running between requests, so a request does not wait for the engine to start.
 * A search borrows an idle process or starts one, and hands it back afterwards. A process idle for too long is closed.
 */
export function createUciPool(start: StartProcess = startProcess, idleMs = 600_000, size = 2) {
  let idle: { path: string; engine: ReturnType<typeof openProcess>; timer: ReturnType<typeof setTimeout> }[] = [];
  const retire = (entry: typeof idle[number]) => {
    clearTimeout(entry.timer);
    idle = idle.filter(other => other !== entry);
    return entry.engine.end();
  };
  return {
    engine(config: EngineConfig, profile: UciProfile): ChessEngine {
      const settings = validateEngineConfig(config);
      return {
        async analyze(fen, options = {}) {
          const board = validPosition(fen, options.history);
          if (options.signal?.aborted) throw new EngineError("CANCELLED", "Analysis cancelled.");
          for (const entry of idle) if (entry.engine.ended) void retire(entry);
          // The most recently used process first, so a spare one can reach its idle limit.
          const waiting = idle.findLast(entry => entry.path === settings.path);
          if (waiting) { clearTimeout(waiting.timer); idle = idle.filter(entry => entry !== waiting); }
          const engine = waiting?.engine ?? openProcess(settings.path, profile, start);
          try { return await engine.search(fen, board, settings, profile, options, true); }
          finally {
            if (!engine.ended) {
              const entry = { path: settings.path, engine, timer: setTimeout(() => { void retire(entry); }, idleMs) };
              // An idle engine must not keep a script or a stopping server alive.
              entry.timer.unref?.();
              idle.push(entry);
              if (idle.length > size) void retire(idle[0]);
            }
          }
        },
      };
    },
    /** Closes the idle processes. */
    async close() { await Promise.all(idle.map(retire)); },
  };
}
