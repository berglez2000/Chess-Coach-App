import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { Chess } from "chess.js";
import type { ChessEngine, EngineInfo, EngineResult } from "@/types/engine";
import { validateEngineConfig, type EngineConfig } from "./config";
import { EngineError } from "./error";
import { parseBestMove, parseInfo } from "./protocol";

export type StartProcess = (path: string, args?: string[]) => ChildProcessWithoutNullStreams;
const startProcess: StartProcess = (path, args = []) => spawn(path, args, { shell: false, stdio: "pipe" });

/** One isolated process per position. No process state is shared between callers. */
export interface UciProfile {
  name: string; args?: string[]; options: string[]; go: string; initializationMs: number; ignoreEvaluation?: boolean;
}
export function createUciEngine(config: EngineConfig, profile: UciProfile, start: StartProcess = startProcess): ChessEngine {
  const settings = validateEngineConfig(config);
  return {
    async analyze(fen, options = {}) {
      let board: Chess;
      try {
        if (/[\r\n\0]/.test(fen) || fen.trim().split(/\s+/).length !== 6) throw new Error();
        board = new Chess(fen);
        if (options.history) {
          const previous = new Chess(options.history.startFen);
          if (/[\r\n\0]/.test(options.history.startFen) || options.history.startFen.trim().split(/\s+/).length !== 6 || options.history.moves.length > 400) throw new Error();
          for (const move of options.history.moves) { if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) throw new Error(); previous.move(move); }
          if (previous.fen() !== board.fen()) throw new Error();
        }
      } catch { throw new EngineError("INVALID_FEN", "Provide a valid standard-chess FEN."); }
      if (options.signal?.aborted) throw new EngineError("CANCELLED", "Analysis cancelled.");
      let child: ChildProcessWithoutNullStreams;
      try { child = start(settings.path, profile.args); }
      catch { throw new EngineError("UNAVAILABLE", `Could not start ${profile.name}. Check its executable path and permissions.`); }
      return new Promise<EngineResult>((resolve, reject) => {
        let phase: "uci" | "ready" | "search" | "closing" = "uci";
        let buffer = "";
        let evaluation: EngineInfo | null = null;
        const variations = new Map<number, Map<number, EngineInfo>>();
        // The last fully searched line of each root move.
        const exact = new Map<string, EngineInfo>();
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
        let result: EngineResult | undefined;
        let failure: EngineError | undefined;
        let closed = false;
        let killTimer: ReturnType<typeof setTimeout> | undefined;
        let closeTimer: ReturnType<typeof setTimeout> | undefined;
        let deadline: ReturnType<typeof setTimeout>;
        const cleanup = () => {
          clearTimeout(deadline); clearTimeout(killTimer); clearTimeout(closeTimer);
          options.signal?.removeEventListener("abort", abort);
          child.stdout.off("data", data);
          child.off("error", processError); child.off("close", close);
          child.stdin.destroy(); child.stdout.destroy(); child.stderr.destroy();
          child.stdin.off("error", processError);
          child.stdout.off("error", processError); child.stderr.off("error", processError);
        };
        const settle = () => {
          cleanup();
          if (failure) reject(failure);
          else if (result) resolve(result);
          else reject(new EngineError("EXITED", `${profile.name} exited before completing analysis.`));
        };
        const send = (command: string) => {
          try { child.stdin.write(`${command}\n`); }
          catch { processError(); }
        };
        const finish = (error?: EngineError) => {
          if (phase === "closing") return;
          phase = "closing"; failure = error;
          clearTimeout(deadline);
          // Keep listeners until close, including asynchronous pipe errors.
          killTimer = setTimeout(() => { if (!closed) child.kill("SIGKILL"); }, 250);
          closeTimer = setTimeout(() => {
            failure ??= new EngineError("EXITED", `${profile.name} did not shut down cleanly.`);
            child.unref(); settle();
          }, 1500);
          send("stop"); send("quit");
        };
        const abort = () => finish(new EngineError("CANCELLED", "Analysis cancelled."));
        const processError = () => finish(new EngineError("UNAVAILABLE", `${profile.name} could not run. Check its executable path and permissions.`));
        const close = () => {
          closed = true;
          if (phase !== "closing") failure = new EngineError("EXITED", `${profile.name} exited before completing analysis.`);
          settle();
        };
        const line = (text: string) => {
          if (phase === "uci" && text === "uciok") {
            phase = "ready";
            for (const option of profile.options) send(option);
            send("ucinewgame"); send("isready");
          } else if (phase === "ready" && text === "readyok") {
            phase = "search";
            clearTimeout(deadline);
            deadline = setTimeout(() => finish(new EngineError("TIMEOUT", `${profile.name} analysis timed out. Try a lower search limit.`)), settings.timeoutMs);
            send(options.history ? `position fen ${options.history.startFen} moves ${options.history.moves.join(" ")}` : `position fen ${fen}`);
            send(profile.go);
          } else if (phase === "search") {
            if (text.startsWith("bestmove")) {
              const bestMove = parseBestMove(text);
              const legal = board.moves({ verbose: true }).map(move => move.from + move.to + (move.promotion ?? ""));
              if ((bestMove === null && legal.length > 0) || (bestMove !== null && !legal.includes(bestMove))) throw new EngineError("PROTOCOL", `${profile.name} returned a best move inconsistent with the position.`);
              result = { ...snapshot(bestMove), bestMove };
              finish();
            } else {
              if (profile.ignoreEvaluation) return;
              const rank = (settings.multiPv ?? 1) > 1 ? Number(/\bmultipv (\d+)\b/.exec(text)?.[1] ?? 1) : 1;
              if (rank < 1 || rank > (settings.multiPv ?? 1)) return;
              const info = parseInfo(text, rank);
              if (info) {
                const variation = new Chess(fen);
                try { for (const move of info.pv) variation.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] }); }
                catch { throw new EngineError("PROTOCOL", `${profile.name} returned an illegal principal variation.`); }
                const ranks = variations.get(info.depth) ?? new Map<number, EngineInfo>();
                ranks.set(rank, info); variations.set(info.depth, ranks);
                if (multi && info.score.bound === "exact" && info.pv.length && info.depth >= (exact.get(info.pv[0])?.depth ?? 0)) exact.set(info.pv[0], info);
                // Bound retained depth snapshots; keep only recent search iterations.
                if (variations.size > 32) variations.delete(Math.min(...variations.keys()));
                if (rank === 1) evaluation = info;
                options.onProgress?.(snapshot());
              }
            }
          }
        };
        const data = (chunk: Buffer | string) => {
          if (phase === "closing") return;
          buffer += chunk.toString();
          if (buffer.length > 1_000_000) { finish(new EngineError("PROTOCOL", `${profile.name} output exceeded the protocol limit.`)); return; }
          const lines = buffer.split("\n"); buffer = lines.pop()!;
          try { for (const text of lines) line(text.trim()); }
          catch (error) { finish(error instanceof EngineError ? error : new EngineError("PROTOCOL", `${profile.name} returned malformed output.`)); }
        };
        child.on("error", processError); child.once("close", close);
        child.stdin.on("error", processError); child.stdout.on("data", data);
        child.stdout.on("error", processError); child.stderr.on("error", processError);
        child.stderr.resume();
        deadline = setTimeout(() => finish(new EngineError("TIMEOUT", `${profile.name} initialization timed out.`)), profile.initializationMs);
        options.signal?.addEventListener("abort", abort, { once: true });
        if (options.signal?.aborted) abort(); else send("uci");
      });
    },
  };
}
