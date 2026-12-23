"use client";
import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { EvaluationBar } from "@/components/chess/evaluation-bar";
import { SEARCH_PRESETS, scoreLabel, type AnalysisPosition, type Candidate, type PositionResult, type SearchPreset } from "@/lib/position-analysis/contract";
import { EQUAL_CHANCES, candidateSteps, gapToBest, lineStart, movePrefix, sharedPlan, type SharedPlan } from "@/lib/position-analysis/plan";
import { usePositionAnalysis } from "./use-position-analysis";
import styles from "./analysis.module.css";

/** A host that shows the candidates on its own board: arrows for them, and their lines stepped move by move. */
export interface CandidateBoard {
  /** The candidate line on the board now, and how many of its half-moves are played. */
  line: { rank: number; index: number; playing: boolean } | null;
  /** Put a candidate's line on the board at one of its half-moves; `play` runs it on from there by itself. */
  onOpen: (candidate: Candidate, fen: string, index: number, play?: boolean) => void;
  onStep: (index: number) => void;
  onPlaying: (playing: boolean) => void;
  onClose: () => void;
  /** The search result on show, or null when there is none. */
  onResult: (result: PositionResult | null) => void;
  /** The candidate the viewer points at or has picked: its plan is the one to draw. */
  onFocus: (rank: number | null) => void;
}

const help = "Stockfish's three best moves. Scores are from White's side: positive favors White, negative favors Black, M is a forced mate. The search has a time limit: lines run up to 24 half-moves and get less reliable towards their end.";
/** Half-moves of a line shown before the rest is asked for. */
const SHOWN = 10;
const list = (items: string[]) => items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0];
function planLabel(plan: SharedPlan, rank: number): string {
  return plan.kind === "transposition" ? `Reaches the same position as line ${rank}` : `Like line ${rank}, plays ${list(plan.moves)}`;
}
function gapLabel({ pawns, chances }: ReturnType<typeof gapToBest>): string {
  const equal = Math.abs(chances) < EQUAL_CHANCES;
  if (pawns === null) return equal ? "practically equal" : `${chances > 0 ? "−" : "+"}${Math.abs(Math.round(chances))}% winning chances`;
  return `${pawns > 0 ? "−" : pawns < 0 ? "+" : ""}${Math.abs(pawns).toFixed(2)}${equal ? " · practically equal" : ""}`;
}

/** Shared opt-in controls. The host decides whether to offer applying a candidate, and whether its board shows the lines. */
export function PositionAnalysisPanel({ position, whiteBottom = true, onPlay, board }: {
  position: AnalysisPosition; whiteBottom?: boolean; onPlay?: (moves: string[]) => void; board?: CandidateBoard;
}) {
  const [enabled, setEnabled] = useState(false);
  const [preset, setPreset] = useState<SearchPreset>("standard");
  const [revision, setRevision] = useState(0);
  const { result, status, error } = usePositionAnalysis(position, preset, enabled, revision);
  const searching = status === "searching";
  // A line on the board keeps the candidates it came from, whatever the search reports meanwhile.
  const [pinned, setPinned] = useState<PositionResult | null>(null);
  const line = board?.line ?? null;
  const shown = line && pinned ? pinned : result;
  // The candidate pointed at, and the one picked by its first move so that it survives a reordering.
  const [hover, setHover] = useState<number | null>(null);
  // A line that scrolls in under a resting pointer is not being pointed at: only a real movement counts.
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const moved = (event: MouseEvent) => {
    const last = pointer.current;
    pointer.current = { x: event.clientX, y: event.clientY };
    return !last || last.x !== event.clientX || last.y !== event.clientY;
  };
  const [picked, setPicked] = useState<string | null>(null);
  const [whole, setWhole] = useState<string | null>(null);
  const focus = hover ?? shown?.candidates.find(candidate => candidate.moves[0].uci === picked)?.rank ?? null;
  const onResult = board?.onResult, onFocus = board?.onFocus;
  useEffect(() => { onResult?.(shown ?? null); }, [onResult, shown]);
  useEffect(() => { onFocus?.(focus); }, [onFocus, focus]);
  useEffect(() => () => { onResult?.(null); onFocus?.(null); }, [onResult, onFocus]);
  // For each candidate after the first, the better line whose idea it shares.
  const plans = useMemo(() => {
    if (!shown) return [];
    const lines = shown.candidates.map(candidate => candidateSteps(shown.fen, candidate));
    return lines.map((steps, index) => {
      for (let other = 0; other < index; other++) { const plan = sharedPlan(steps, lines[other]); if (plan) return planLabel(plan, shown.candidates[other].rank); }
      return null;
    });
  }, [shown]);
  const start = shown ? lineStart(shown.fen) : null;
  const open = (candidate: Candidate, index: number, play = false) => { if (!board || !shown) return; setPinned(shown); board.onOpen(candidate, shown.fen, index, play); };
  const statusText = searching ? `Searching · up to ${SEARCH_PRESETS[preset].milliseconds / 1000} seconds per position${result?.evaluation ? ` · Depth ${result.evaluation.depth} · Partial results` : ""}`
    : status === "complete" ? `${result?.terminal ? "Position ended" : "Search complete"}${result?.evaluation && !result.terminal ? ` · Depth ${result.evaluation.depth}` : ""}${enabled ? " · Follows the board" : ""}`
    : status === "stopped" ? "Analysis stopped · Partial results" : error ? "Search failed" : "Off. Turn it on to see the engine's three best moves here.";
  return <section aria-label="Deeper position analysis" className={styles.panel} data-embedded={board ? "" : undefined} onMouseMove={board && moved}>
    <div className={styles.actions}>
      <h2 title={board ? help : undefined}>Position analysis</h2>
      {!board && <span className={styles.badge} title={help}>Stockfish · Top 3</span>}
      <select aria-label="Analysis thinking time" title="Thinking time" className={styles.time} value={preset} onChange={event => setPreset(event.target.value as SearchPreset)}>{Object.entries(SEARCH_PRESETS).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}</select>
    </div>
    <div className={styles.actions}>
      <button type="button" className={styles.primary} onClick={() => { if (searching) setEnabled(false); else { setEnabled(true); setRevision(value => value + 1); } }}>{searching ? "Stop analysis" : error ? "Retry analysis" : "Analyze position"}</button>
      {enabled && !searching && <button type="button" className={styles.button} onClick={() => setEnabled(false)}>Disable analysis</button>}
    </div>
    <p role="status" aria-label="Analysis status" className={styles.muted}>{statusText}</p>
    {error && <p role="alert" className={styles.error}>{error}{result && " Partial results are retained."}</p>}
    {shown && <div className={styles.results}>
      {!board && <EvaluationBar evaluation={shown.evaluation} whiteBottom={whiteBottom} />}
      <div className={styles.lines}>
        {shown.terminal && <p className={styles.terminal}>{shown.terminal === "checkmate" ? `${shown.evaluation?.score.kind === "mate" && shown.evaluation.score.winner === "WHITE" ? "White" : "Black"} delivered checkmate.` : shown.terminal === "stalemate" ? "Stalemate · Draw" : "Draw · Position ended"}</p>}
        {start && shown.candidates.length > 0 && <p className={styles.turn}>Best moves for {start.white ? "White" : "Black"}{board && !line && <span> · click a move to see it on the board</span>}</p>}
        {start && shown.candidates.map((candidate, index) => {
          const root = candidate.moves[0], active = line?.rank === candidate.rank ? line : null;
          const full = whole === root.uci || (active !== null && active.index > SHOWN);
          const playing = active?.playing ?? false;
          return <div className={styles.candidate} key={candidate.rank} data-active={active ? "" : undefined} data-focus={!line && focus === candidate.rank ? "" : undefined}
            onMouseMove={board && (event => { if (moved(event)) setHover(candidate.rank); })} onMouseLeave={board && (() => setHover(null))}>
            <div className={styles.candidateHead}>
              {board
                ? <button type="button" className={styles.pick} aria-pressed={picked === root.uci} title="Keep this line's plan on the board" onClick={() => setPicked(picked === root.uci ? null : root.uci)}><strong>{candidate.rank}. {root.san}</strong></button>
                : <strong>{candidate.rank}. {root.san}</strong>}
              <span className={styles.score}>{scoreLabel(candidate.evaluation)}</span>
              {index > 0 && (() => { const gap = gapToBest(shown.candidates[0].evaluation, candidate.evaluation, start.white);
                return <span className={styles.gap} data-equal={Math.abs(gap.chances) < EQUAL_CHANCES ? "" : undefined} title="Compared with the first line">{gapLabel(gap)}</span>; })()}
              <span className={styles.depth}>Depth {candidate.evaluation.depth}</span>
              {board && <button type="button" className={styles.run} aria-pressed={playing} aria-label={playing ? `Pause line ${candidate.rank}` : `Play line ${candidate.rank} on the board`} title={playing ? "Pause" : "Play this line on the board"}
                onClick={() => { if (playing) board.onPlaying(false); else if (active && active.index < candidate.moves.length) board.onPlaying(true); else open(candidate, 1, true); }}>{playing ? "❚❚" : "▶"}</button>}
            </div>
            {plans[index] && <p className={styles.plan}>{plans[index]}</p>}
            <div role="group" aria-label={`Line ${candidate.rank}`} className={styles.continuation}>
              {(full ? candidate.moves : candidate.moves.slice(0, SHOWN)).map((move, step) => { const prefix = movePrefix(start, step); return <Fragment key={step}>
                {prefix && <span className={styles.number}>{prefix} </span>}
                {board ? <button type="button" className={styles.chip} aria-current={active?.index === step + 1 ? "step" : undefined} onClick={() => open(candidate, step + 1)}>{move.san}</button> : move.san}{" "}
              </Fragment>; })}
              {candidate.moves.length > SHOWN && <button type="button" className={styles.more} aria-expanded={full} onClick={() => setWhole(full ? null : root.uci)}>{full ? "less" : `+${candidate.moves.length - SHOWN} more`}</button>}
            </div>
            {board && active && <div className={styles.stepper}>
              <button type="button" className={styles.button} aria-label="Previous move of the line" disabled={active.index === 0} onClick={() => board.onStep(active.index - 1)}>‹</button>
              <button type="button" className={styles.button} aria-label="Next move of the line" disabled={active.index >= candidate.moves.length} onClick={() => board.onStep(active.index + 1)}>›</button>
              <button type="button" className={styles.button} onClick={board.onClose}>Back to the game</button>
            </div>}
            {onPlay && <button type="button" className={styles.button} onClick={() => onPlay([root.uci])}>Try {root.san}</button>}
          </div>;
        })}
        {!shown.terminal && shown.candidates.length < 3 && <p className={styles.muted}>{searching ? "Candidates are still being searched." : `${shown.candidates.length} candidate${shown.candidates.length === 1 ? "" : "s"} available at this search limit.`}</p>}
      </div>
    </div>}
  </section>;
}
