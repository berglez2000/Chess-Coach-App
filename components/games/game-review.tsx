"use client";

import styles from "./game-review.module.css";
import { Chess } from "chess.js";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { NormalizedEvaluation } from "@/types/analysis";
import type { ChessColor } from "@/types/game";
import type { AnalysisStatus, ReviewGame } from "@/types/saved-game";
import { gameAccuracy, winPercent } from "@/lib/analysis/accuracy";
import { playLine, type LineStep } from "@/lib/analysis/lines";
import { isError, reviewMark } from "@/lib/analysis/marks";
import { phaseSpans } from "@/lib/analysis/phases";
import { bookMoment, moveVerdict } from "@/lib/analysis/verdict";
import { UNKNOWN_OPENING, openingFamily, openingFamilyHref } from "@/lib/openings/family";
import type { AnalysisPosition, Candidate, PositionResult } from "@/lib/position-analysis/contract";
import { candidateSteps, lineStart, planMoves } from "@/lib/position-analysis/plan";
import { PositionAnalysisPanel } from "@/components/analysis/position-panel";
import { boardTheme } from "@/components/chess/board-theme";
import { ExplorationBoard } from "@/components/chess/exploration-board";
import { PracticeBoard } from "@/components/chess/practice-board";
import { ReplayBoard } from "@/components/chess/replay-board";
import { CapturedPieces } from "@/components/chess/captured-pieces";
import { useMoveSound } from "@/components/chess/use-move-sound";
import { EvaluationBar, shortEvaluation } from "@/components/chess/evaluation-bar";
import { EnginePanel } from "./engine-panel";
import { EvaluationGraph } from "./evaluation-graph";
import { MoveList } from "./move-list";
import { MARKS, MoveMark, type DisplayMark } from "./move-mark";
import { CoachingSummaryPanel } from "./coaching-summary-panel";
import { NoteEditor } from "./note-editor";
import { PositionHistoryNote } from "./position-history-note";
import { ReviewClosing } from "./review-closing";
import { ReviewSummary } from "./review-summary";
import { useMediaQuery } from "@/components/ui/use-media-query";

/**
 * An engine line stepped through on the board: the better move ("best"), what the played move leads to ("explain"),
 * or one of the live candidates ("engine"). A candidate's line is kept as it was when opened, with the position it
 * was searched from, so the search does not start again under it.
 */
type Line = { kind: "best" | "explain"; index: number }
  | { kind: "engine"; index: number; rank: number; steps: LineStep[]; evaluation: NormalizedEvaluation; fen: string; position: AnalysisPosition };
/** What the panel shows: the summary a review opens on, the game move by move, or the closing cards after the last move. */
type View = "summary" | "moves" | "closing";
const tabs = ["coaching", "engine"] as const;

function formatCategory(category: string): string {
  const [group, name] = category.split(".");
  const title = group.charAt(0).toUpperCase() + group.slice(1);
  return name ? `${title}: ${name.replace(/_/g, " ")}` : title;
}

const icon = (path: ReactNode) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>;
const icons = {
  back: icon(<path d="M19 12H5M11 6l-6 6 6 6" />),
  first: icon(<><path d="M18 6l-7 6 7 6" /><path d="M7 5v14" /></>),
  previous: icon(<path d="M15 6l-7 6 7 6" />),
  next: icon(<path d="M9 6l7 6-7 6" />),
  last: icon(<><path d="M6 6l7 6-7 6" /><path d="M17 5v14" /></>),
  play: icon(<path d="M8 5l11 7-11 7z" fill="currentColor" stroke="none" />),
  pause: icon(<path d="M8 5v14M16 5v14" />),
  flip: icon(<><path d="M7 4v16M4 7l3-3 3 3" /><path d="M17 20V4M14 17l3 3 3-3" /></>),
  sound: icon(<><path d="M4 10v4h3l5 4V6l-5 4z" fill="currentColor" stroke="none" /><path d="M16 9a4 4 0 010 6" /></>),
  muted: icon(<><path d="M4 10v4h3l5 4V6l-5 4z" fill="currentColor" stroke="none" /><path d="M16 9l5 6M21 9l-5 6" /></>),
};

/**
 * Mount a fresh review for each imported game. Selected ply owns all replay state. Notes can be written only for a saved game (`gameId`).
 * `practiceHref` leads from the closing cards to the puzzles made from this game.
 */
export function GameReview({ game, gameId, userColor, status, initialPly = 0, practiceHref, aiCoaching = true }: { game: ReviewGame; gameId?: string; userColor: ChessColor; status: AnalysisStatus; initialPly?: number; practiceHref?: string; aiCoaching?: boolean }) {
  const { play, muted, toggleMuted } = useMoveSound();
  const [selectedPly, setSelectedPly] = useState(() => Math.max(0, Math.min(game.moves.length, Number.isInteger(initialPly) ? initialPly : 0)));
  // A review opens on its summary; a link to a particular move goes straight to it.
  const [view, setView] = useState<View>(selectedPly > 0 ? "moves" : "summary");
  const [line, setLine] = useState<Line | null>(null);
  // A candidate's line playing itself on the board, a move a second.
  const [running, setRunning] = useState(false);
  // What the live engine search shows for the position on the board, and the candidate the viewer points at.
  const [live, setLive] = useState<PositionResult | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const [exploration, setExploration] = useState<string | null>(null);
  // Starting FEN of a practice game against the engine. Like exploration, it leaves the recorded game.
  const [practice, setPractice] = useState<string | null>(null);
  const away = exploration ?? practice;
  const [gameNote, setGameNote] = useState(game.note ?? "");
  const [moveNotes, setMoveNotes] = useState<Record<number, string>>(() => Object.fromEntries(game.moves.flatMap(move => move.note ? [[move.ply, move.note]] : [])));
  const [tab, setTab] = useState<typeof tabs[number]>("coaching");
  const [flipped, setFlipped] = useState(false);
  const [playing, setPlaying] = useState(false);
  // Very wide screens have room for everything at once: summary left of the board, review and engine right of it.
  const wide = useMediaQuery("(min-width: 2000px)");
  const total = game.moves.length;
  const selectedMove = selectedPly === 0 ? null : game.moves[selectedPly - 1];
  const analysis = selectedMove?.analysis ?? null;
  const coaching = selectedMove?.coaching ?? null;
  const marks = useMemo(() => game.moves.map(reviewMark), [game.moves]);
  const mark = selectedMove ? marks[selectedPly - 1] : null;
  const moveLabel = selectedMove ? `${selectedMove.moveNumber}${selectedMove.color === "WHITE" ? "." : "…"} ${selectedMove.san}` : "";

  // Saved engine moves, replayed from the position before the selected move so each one can be shown on the board.
  const bestLine = useMemo(() => selectedMove && analysis?.bestMoveSan && mark !== "best"
    ? playLine(selectedMove.fenBefore, analysis.pvSan.length ? analysis.pvSan : [analysis.bestMoveSan], 8) : [], [selectedMove, analysis, mark]);
  const replyLine = useMemo(() => selectedMove ? playLine(selectedMove.fenBefore, [selectedMove.uci, ...(analysis?.after?.pv ?? [])], 9) : [], [selectedMove, analysis]);
  const steps = line?.kind === "engine" ? line.steps : line?.kind === "best" ? bestLine : replyLine;
  const step = line && line.index > 0 ? steps[line.index - 1] : null;
  const lineFen = line?.kind === "engine" ? line.fen : selectedMove?.fenBefore;
  const fen = line && lineFen ? step?.fenAfter ?? lineFen : selectedMove?.fenAfter ?? game.initialFen;
  // The live search follows the board, except under a candidate's own line: that stays on the position it came from.
  const gamePosition = useMemo(() => ({ startFen: game.initialFen, moves: game.moves.slice(0, selectedPly).map(move => move.uci) }), [game, selectedPly]);
  const analysisPosition = line?.kind === "engine" ? line.position : line ? { startFen: fen, moves: [] } : gamePosition;
  const positionEnded = useMemo(() => { try { return new Chess(selectedMove?.fenAfter ?? game.initialFen).isGameOver(); } catch { return true; } }, [selectedMove, game.initialFen]);

  const analyzed = game.moves.filter(move => move.analysis);
  const complete = total > 0 && analyzed.length === total;
  const mixedRuns = new Set(analyzed.map(move => move.analysis!.runId)).size > 1;
  // A partly analyzed game would rate only the moves reached so far.
  const accuracy = useMemo(() => game.moves.length > 0 && game.moves.every(move => move.analysis) ? gameAccuracy(game.moves) : null, [game.moves]);
  // The moments worth stopping at are the player's own errors, the serious ones first.
  const keyMoments = useMemo(() => {
    const own = game.moves.filter((move, index) => move.color === userColor && isError(marks[index]));
    const serious = own.filter(move => marks[move.ply - 1] !== "inaccuracy");
    return serious.length ? serious : own;
  }, [game.moves, marks, userColor]);
  const nextKeyMoment = keyMoments.find(move => move.ply > selectedPly) ?? keyMoments[0];
  // White's winning chances after every move. A missing evaluation repeats the previous position.
  const chances = useMemo(() => {
    const first = game.moves[0]?.analysis?.before;
    const values = [first ? winPercent(first) : 50];
    for (const move of game.moves) values.push(move.analysis?.after ? winPercent(move.analysis.after) : values[values.length - 1]);
    return values;
  }, [game.moves]);
  const phases = useMemo(() => phaseSpans(game.moves).map(span => ({ ...span, accuracy: accuracy ? gameAccuracy(game.moves.slice(span.first, span.last + 1)) : null })), [game.moves, accuracy]);
  const dots = useMemo(() => game.moves.flatMap((move, index) => { const value = marks[index]; return isError(value) ? [{ ply: move.ply, mark: value }] : []; }), [game.moves, marks]);

  const select = useCallback((ply: number, automatic = false) => {
    const next = Math.max(0, Math.min(total, ply));
    if (next !== selectedPly || line) {
      // Backward navigation uses the ordinary move sound, rather than announcing
      // a capture or game ending that is being undone.
      play(next > selectedPly ? game.moves[next - 1]?.san ?? "" : "",
        next > selectedPly && next === total && game.metadata.result !== "*");
    }
    if (!automatic) setPlaying(false);
    setExploration(null);
    setPractice(null);
    setLine(null);
    setSelectedPly(next);
    setView("moves");
  }, [total, selectedPly, line, play, game.moves, game.metadata.result]);
  /** Leave the moves for the summary or the closing cards. The selected move stays where it is. */
  const show = useCallback((next: View) => {
    setPlaying(false); setLine(null); setExploration(null); setPractice(null);
    setView(next);
  }, []);
  const start = useCallback(() => { if (selectedPly === 0) select(1); else setView("moves"); }, [selectedPly, select]);
  const openLine = (kind: "best" | "explain", index: number) => {
    const moves = kind === "best" ? bestLine : replyLine;
    const next = Math.max(0, Math.min(moves.length, index));
    if (next > 0) play(moves[next - 1].san);
    setPlaying(false);
    setLine({ kind, index: next });
  };
  const stepLine = useCallback((index: number) => {
    if (!line) return;
    const next = Math.max(0, Math.min(steps.length, index));
    if (next !== line.index) play(next > line.index ? steps[next - 1].san : "");
    setLine({ ...line, index: next });
  }, [line, steps, play]);
  const openCandidate = (candidate: Candidate, root: string, index: number, run = false) => {
    const moves = candidateSteps(root, candidate);
    const next = Math.max(0, Math.min(moves.length, index));
    if (next > 0) play(moves[next - 1].san);
    setPlaying(false); setRunning(run);
    setLine({ kind: "engine", index: next, rank: candidate.rank, steps: moves, evaluation: candidate.evaluation, fen: root, position: analysisPosition });
  };
  const leave = (startFen: string, mode: "explore" | "practice") => {
    setPlaying(false); setLine(null);
    if (mode === "explore") setExploration(startFen); else setPractice(startFen);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (away) return;
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable) return;
      if (e.key === "Escape" && line) { e.preventDefault(); setLine(null); return; }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const delta = e.key === "ArrowRight" ? 1 : -1;
      // The arrows walk the whole review: from the summary into the game, and past the last move to the closing cards.
      if (view === "summary") { if (delta > 0 && total > 0) start(); }
      else if (view === "closing") { if (delta < 0) setView("moves"); }
      else if (line) { setRunning(false); stepLine(line.index + delta); }
      else if (delta > 0 && selectedPly === total && total > 0) show("closing");
      else select(selectedPly + delta);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [select, stepLine, start, show, selectedPly, total, away, line, view]);

  const lineRunning = running && line?.kind === "engine" && line.index < steps.length;
  useEffect(() => {
    if (!lineRunning || !line) return;
    const timer = setTimeout(() => stepLine(line.index + 1), 1000);
    return () => clearTimeout(timer);
  }, [lineRunning, line, stepLine]);

  // The engine tab scrolls inside the panel: bring the candidate lines up as they arrive rather than leave them under the fold.
  const liveCount = live?.candidates.length ?? 0;
  useEffect(() => {
    const top = topRef.current, lines = top?.querySelector('section[aria-label="Deeper position analysis"]');
    if (!top || !lines || !liveCount) return;
    const view = top.getBoundingClientRect(), box = lines.getBoundingClientRect();
    if (box.bottom > view.bottom) top.scrollTop += Math.min(box.top - view.top - 8, box.bottom - view.bottom + 8);
  }, [liveCount]);

  const autoplay = playing && view === "moves" && !away && !line && selectedPly < total;
  useEffect(() => {
    if (!autoplay) return;
    const timer = setTimeout(() => select(selectedPly + 1, true), 1200);
    return () => clearTimeout(timer);
  }, [autoplay, selectedPly, select]);

  const { metadata } = game;
  const details = game.details ?? {};
  const time = metadata.timeControl?.match(/^(\d+)(?:\+(\d+))?$/);
  const timeLabel = time ? `${Number(time[1]) / 60} min${time[2] ? ` + ${time[2]} sec` : ""}` : metadata.timeControl;
  // The opening is named as far as the selected move has taken it: the name grows over the first moves, then stays.
  // At the start, and for a game without a name for each move, it is the name the whole game ended up with.
  const currentOpening = selectedPly > 0 && game.moves.some(move => move.openingName)
    ? game.moves.slice(0, selectedPly).findLast(move => move.openingName)?.openingName ?? null : metadata.openingName;
  const userWon = metadata.result === (userColor === "WHITE" ? "1-0" : "0-1");
  const outcome = metadata.result === "*" ? null : metadata.result === "1/2-1/2" ? "Draw" : userWon ? "You won" : "You lost";
  const ratingGap = metadata.whiteRating !== undefined && metadata.blackRating !== undefined
    ? (userColor === "WHITE" ? metadata.blackRating - metadata.whiteRating : metadata.whiteRating - metadata.blackRating) : null;
  const duration = details.durationSeconds;
  const durationLabel = duration === undefined ? null : duration >= 3600 ? `${Math.floor(duration / 3600)} h ${Math.floor(duration / 60) % 60} min` : `${Math.floor(duration / 60)} min ${duration % 60} s`;
  // Seconds the mover used, from consecutive [%clk] samples; increment is added back.
  const timeSpent = (ply: number) => {
    const move = game.moves[ply - 1];
    if (move?.clockSeconds === undefined) return undefined;
    const previous = game.moves.slice(0, ply - 1).findLast(other => other.color === move.color);
    const before = previous ? previous.clockSeconds : details.baseSeconds;
    if (before === undefined) return undefined;
    const spent = before - move.clockSeconds + (details.incrementSeconds ?? 0);
    return spent >= 0 ? Math.round(spent * 10) / 10 : undefined;
  };
  const spent = selectedMove ? timeSpent(selectedPly) : undefined;
  const whiteBottom = (userColor === "WHITE") !== flipped;
  const player = (color: ChessColor) => {
    const seconds = game.moves.slice(0, selectedPly).findLast(move => move.color === color)?.clockSeconds;
    const rating = color === "WHITE" ? metadata.whiteRating : metadata.blackRating;
    const name = color === "WHITE" ? metadata.whiteName ?? "White" : metadata.blackName ?? "Black";
    return <div role="group" className={styles.player} aria-label={`${color === "WHITE" ? "White" : "Black"} player`}>
      <span className={`${styles.avatar} ${color === "BLACK" ? styles.blackAvatar : ""}`} aria-hidden="true">{color === "WHITE" ? "W" : "B"}</span>
      <strong>{name}</strong>{rating !== undefined && <span className={styles.rating}>({rating})</span>}
      <CapturedPieces fen={fen} startFen={game.initialFen} color={color} />
      {seconds !== undefined && !line && <span className={styles.clock} aria-label={`${name} clock`}>{seconds >= 3600 ? `${Math.floor(seconds / 3600)}:` : ""}{seconds >= 3600 ? String(Math.floor(seconds / 60) % 60).padStart(2, "0") : Math.floor(seconds / 60)}:{String(Math.floor(seconds % 60)).padStart(2, "0")}</span>}
    </div>;
  };

  // On the board: the better move in green, and for a real error the reply that punishes it in red.
  const arrows = useMemo(() => {
    if (!isError(mark)) return [];
    const best = bestLine[0], reply = replyLine[1];
    return [
      ...(best ? [{ startSquare: best.uci.slice(0, 2), endSquare: best.uci.slice(2, 4), color: boardTheme.arrowBest }] : []),
      ...(reply && mark !== "inaccuracy" ? [{ startSquare: reply.uci.slice(0, 2), endSquare: reply.uci.slice(2, 4), color: boardTheme.arrowThreat }] : []),
    ];
  }, [mark, bestLine, replyLine]);
  const shownMark: DisplayMark | null = selectedMove?.positiveHighlight ? "highlight" : mark;
  // The coach's line on a move it wrote nothing about: the opening, a forced mate, what an error cost, or the plain mark.
  const verdict = selectedMove ? moveVerdict({ move: selectedMove, mark, previousMark: selectedPly > 1 ? marks[selectedPly - 2] : null,
    book: bookMoment(game.moves, selectedPly - 1), reply: replyLine[1]?.san, userColor, spent, baseSeconds: details.baseSeconds }) : "";
  const boardMark = !line ? shownMark : line.kind === "engine" || line.index !== 1 ? null : line.kind === "best" ? "best" : shownMark;
  // The live candidates count only while the board shows the very position they were searched for.
  const liveHere = live && line?.kind !== "engine" && live.fen.split(" ", 2).join(" ") === fen.split(" ", 2).join(" ") ? live : null;
  // With the live search on, its candidates take the board: every first move, the first choice strongest, or the
  // next moves of the line the viewer points at, fading as they get further away.
  const liveArrows = useMemo(() => {
    if (!liveHere?.candidates.length) return null;
    const arrow = (uci: string, color: string) => ({ startSquare: uci.slice(0, 2), endSquare: uci.slice(2, 4), color });
    const pointed = liveHere.candidates.find(candidate => candidate.rank === focus);
    // One arrow per pair of squares: the board cannot draw two on top of each other.
    const seen = new Set<string>();
    const once = (uci: string) => !seen.has(uci.slice(0, 4)) && Boolean(seen.add(uci.slice(0, 4)));
    if (pointed) return planMoves(candidateSteps(liveHere.fen, pointed)).filter(move => once(move.uci)).map((move, index) => arrow(move.uci, boardTheme.arrowPlan[index])).reverse();
    return liveHere.candidates.filter(candidate => once(candidate.moves[0].uci))
      .map(candidate => arrow(candidate.moves[0].uci, candidate.rank === 1 ? boardTheme.arrowBest : boardTheme.arrowCandidate)).reverse();
  }, [liveHere, focus]);
  const evaluation = line?.kind === "engine" ? line.evaluation : liveHere?.evaluation ? liveHere.evaluation
    : line ? (line.kind === "best" || line.index === 0 ? analysis?.before : analysis?.after) : selectedPly === 0 ? game.moves[0]?.analysis?.before : analysis?.after;

  const header = (
    <header className={styles.header}>
      <h1 id="review-heading">{metadata.whiteName ?? "White"} <span>vs.</span> {metadata.blackName ?? "Black"}</h1>
      <p className={styles.chips}>
        <span data-outcome={outcome === "You won" ? "won" : outcome === "You lost" ? "lost" : undefined}>{metadata.result}{outcome ? ` · ${outcome}` : ""}</span>
        {accuracy?.[userColor] != null && <span>{accuracy[userColor].toFixed(1)}% accuracy</span>}
        {currentOpening && <Link href={openingFamilyHref(openingFamily(currentOpening))} title="All my games in this opening">{currentOpening}</Link>}
        {!complete && <span role="status" data-partial="">Saved analysis: {analyzed.length} of {total} moves{analyzed.length > 0 ? " (partial)" : ""}.</span>}
      </p>
      {complete && <p role="status" className="sr-only">Saved analysis: {analyzed.length} of {total} moves.</p>}
      <details className={styles.info}><summary>Game info</summary><div>
        <dl>
          <div><dt>Result</dt><dd>{metadata.result}{outcome ? ` · ${outcome}` : ""}</dd></div>
          {metadata.termination && <div><dt>Ending</dt><dd>{metadata.termination}</dd></div>}
          {metadata.playedAt && <div><dt>Date</dt><dd>{metadata.playedAt.slice(0, 10)}</dd></div>}
          <div><dt>Opening</dt><dd>{metadata.openingName ? <>{metadata.openingName}{metadata.eco ? ` (${metadata.eco})` : ""}<Link href={openingFamilyHref(metadata.openingFamily ?? openingFamily(metadata.openingName))} className="block underline">All my games in this opening</Link></> : UNKNOWN_OPENING}</dd></div>
          {metadata.timeControl && <div><dt>Time control</dt><dd>{timeLabel}</dd></div>}
          <div><dt>Length</dt><dd>{Math.ceil(total / 2)} moves{durationLabel ? ` · ${durationLabel}` : ""}</dd></div>
          {accuracy && <div><dt>Accuracy</dt><dd>{(["WHITE", "BLACK"] as const).flatMap(color => accuracy[color] === null ? [] : [`${color === "WHITE" ? "White" : "Black"} ${accuracy[color].toFixed(1)}%`]).join(" · ")}</dd></div>}
          {ratingGap !== null && <div><dt>Rating gap</dt><dd>{ratingGap === 0 ? "Even" : `Opponent ${ratingGap > 0 ? "+" : "−"}${Math.abs(ratingGap)}`}</dd></div>}
          {(metadata.event || details.sourceSite) && <div><dt>Event</dt><dd>{[metadata.event, details.sourceSite].filter(Boolean).join(" · ")}</dd></div>}
        </dl>
        {details.gameUrl && <a href={details.gameUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline">View original game ↗</a>}
        {mixedRuns && <p>These results include multiple analysis runs. A retry may still be incomplete.</p>}
        <p className="text-[var(--fg-3)]">Tip: right-drag on the board to draw an arrow, Shift + right-drag for blue. Left-click the board to clear.</p>
      </div></details>
    </header>
  );

  const boardColumn = (
    <div className={styles.boardColumn}>
      {practice ? <PracticeBoard key={practice} startFen={practice} gameStartFen={game.initialFen} userColor={userColor} flipped={flipped} onSound={play} onExit={() => setPractice(null)} />
      : exploration ? <ExplorationBoard key={exploration} startFen={exploration} gameStartFen={game.initialFen} userColor={userColor} flipped={flipped} onExit={() => setExploration(null)} /> : <>
        {player(whiteBottom ? "BLACK" : "WHITE")}
        <div className={styles.boardRow}>
          <EvaluationBar evaluation={evaluation} whiteBottom={whiteBottom} />
          <div className={styles.board}><ReplayBoard fen={fen} userColor={userColor} flipped={flipped} lastMove={line ? step?.uci : selectedMove?.uci} mark={boardMark} arrows={liveArrows ?? (line ? undefined : arrows)} /></div>
        </div>
        {player(whiteBottom ? "WHITE" : "BLACK")}
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {selectedMove ? `Move ${selectedMove.moveNumber}${selectedMove.color === "WHITE" ? "." : "..."} ${selectedMove.san}` : "Initial position"}
          {` · Half-move ${selectedPly} of ${total}`}
          {line && ` · ${line.kind === "engine" ? `Engine line ${line.rank}` : line.kind === "best" ? "Better line" : "Explanation"}, step ${line.index} of ${steps.length}`}
        </p>
      </>}
    </div>
  );

  const canExplain = Boolean(selectedMove) && (replyLine.length > 1 || Boolean(coaching));
  const button = (primary: boolean) => `${styles.action} ${primary ? styles.primary : ""}`;
  // Quiet links under the coach: they leave the recorded game, so they stay out of the way of the review itself.
  const tools = (keyMoment: boolean) => <div className={styles.quietRow}>
    {keyMoment && nextKeyMoment && <button type="button" className={`${styles.quiet} ${styles.keyLink}`} onClick={() => select(nextKeyMoment.ply)}>Next key moment →</button>}
    <button type="button" className={styles.quiet} onClick={() => leave(selectedMove?.fenAfter ?? game.initialFen, "explore")}>Explore position</button>
    <button type="button" className={styles.quiet} disabled={positionEnded} title={positionEnded ? "The game is over in this position" : undefined} onClick={() => leave(selectedMove?.fenAfter ?? game.initialFen, "practice")}>Play on against the engine</button>
  </div>;
  const coach = away
    ? <p className={styles.bubbleText}>{practice ? "Recorded evaluations and coaching are hidden while you play against the engine. Select a game move to leave the practice game, or return to review to restore your selected position." : "Recorded evaluations and coaching are hidden during exploration. Select a game move to leave the variation, or return to review to restore your selected position."}</p>
    : line?.kind === "engine" ? <>
      <div className={styles.bubble}>
        <div className={styles.bubbleHead}>
          <h2 className={styles.bubbleTitle}>Engine line {line.rank}: {steps[0]?.san}</h2>
          <span className={styles.evalChip}>{shortEvaluation(line.evaluation)}</span>
        </div>
        <p className={styles.bubbleText} aria-live="polite">{step ? step.description : "The position the engine searched from."}</p>
      </div>
      <div className={styles.actions}>
        <button type="button" className={button(false)} aria-label="Previous step" disabled={line.index === 0} onClick={() => { setRunning(false); stepLine(line.index - 1); }}>{icons.previous}</button>
        <button type="button" className={button(false)} aria-label={lineRunning ? "Pause the line" : "Play the line"} aria-pressed={lineRunning} disabled={!lineRunning && line.index >= steps.length} onClick={() => setRunning(!lineRunning)}>{lineRunning ? icons.pause : icons.play}</button>
        <button type="button" className={button(line.index < steps.length)} aria-label="Next step" disabled={line.index >= steps.length} onClick={() => { setRunning(false); stepLine(line.index + 1); }}>{icons.next}</button>
        <button type="button" className={button(line.index >= steps.length)} onClick={() => setLine(null)}>Resume</button>
      </div>
      <button type="button" className={styles.quiet} onClick={() => leave(fen, "explore")}>Explore from this position</button>
    </> : !selectedMove ? <>
      <div className={styles.bubble}>
        <h2 className={styles.bubbleTitle}>Starting position</h2>
        <p className={styles.bubbleText}>{analyzed.length > 0 ? "Step through the game move by move." : "Step through the moves. Analyze the game to see how each one rates."}</p>
      </div>
      <div className={styles.actions}>
        <button type="button" className={button(true)} aria-label="Next move" disabled={total === 0} onClick={() => select(1)}>Next →</button>
      </div>
      {tools(true)}
    </> : line ? <>
      <div className={styles.bubble}>
        <div className={styles.bubbleHead}>
          {line.kind === "best" && <MoveMark mark="best" size="medium" />}
          <h2 className={styles.bubbleTitle}>{line.kind === "best" ? `${bestLine[0]?.san} is best` : `Explaining ${moveLabel}`}</h2>
          {evaluation && <span className={styles.evalChip}>{shortEvaluation(evaluation)}</span>}
        </div>
        <p className={styles.bubbleText} aria-live="polite">{step ? step.description : `The position before ${moveLabel}.`}</p>
        {line.kind === "explain" && coaching && <div className={styles.explanation}>
          <p><strong>Why this matters</strong>{coaching.explanation}</p>
          <p><strong>Lesson</strong>{coaching.lesson}</p>
          <p className={styles.category}>{formatCategory(coaching.category)}</p>
        </div>}
      </div>
      <div className={styles.actions}>
        <button type="button" className={button(false)} aria-label="Previous step" disabled={line.index === 0} onClick={() => stepLine(line.index - 1)}>{icons.previous}</button>
        <button type="button" className={button(line.index < steps.length)} aria-label="Next step" disabled={line.index >= steps.length} onClick={() => stepLine(line.index + 1)}>{icons.next}</button>
        <button type="button" className={button(line.index >= steps.length)} onClick={() => setLine(null)}>{line.kind === "best" ? "Resume" : "Got it"}</button>
      </div>
      {line.kind === "best" && <button type="button" className={styles.quiet} onClick={() => leave(selectedMove.fenBefore, "explore")}>Try the better move yourself</button>}
    </> : <>
      <div className={styles.bubble}>
        <div className={styles.bubbleHead}>
          {shownMark && <MoveMark mark={shownMark} size="medium" />}
          <h2 className={styles.bubbleTitle}>{mark ? `${selectedMove.san} ${MARKS[mark].phrase}` : moveLabel}</h2>
          {analysis?.after && <span className={styles.evalChip}>{shortEvaluation(analysis.after)}</span>}
        </div>
        <p className={styles.bubbleText}>{coaching?.headline ?? (verdict
          || (analysis ? "The saved engine results are too thin to rate this move." : status === "ENGINE_RUNNING" ? "The engine is still analyzing this game." : "This move has not been analyzed yet."))}</p>
        {(selectedMove.pgnAnnotation || selectedMove.pgnComment) && <p className={styles.pgn}><span className="font-semibold">From your PGN: </span>{selectedMove.pgnAnnotation && <span className="font-mono font-semibold">{selectedMove.san}{selectedMove.pgnAnnotation} </span>}{selectedMove.pgnComment}</p>}
        {selectedMove.history && <PositionHistoryNote history={selectedMove.history} move={selectedMove} own={selectedMove.color === userColor} />}
        {(selectedMove.positiveHighlight || spent !== undefined) && <p className={styles.meta}>{selectedMove.positiveHighlight && <span>Positive highlight</span>}{spent !== undefined && <span>{spent} s spent</span>}</p>}
        {gameId && <div className={styles.note}><NoteEditor key={selectedMove.ply} gameId={gameId} ply={selectedMove.ply} subject={moveLabel} note={moveNotes[selectedMove.ply] ?? ""} onSaved={note => setMoveNotes(notes => ({ ...notes, [selectedMove.ply]: note }))} /></div>}
      </div>
      <div className={styles.actions}>
        {canExplain && <button type="button" className={button(Boolean(coaching) && isError(mark))} onClick={() => openLine("explain", replyLine.length ? 1 : 0)}>Explain</button>}
        {bestLine.length > 0 && <button type="button" className={button(false)} onClick={() => openLine("best", 1)}>Best</button>}
        {selectedPly === total
          ? <button type="button" className={button(!isError(mark))} onClick={() => show("closing")}>Finish review →</button>
          : <button type="button" className={button(!isError(mark))} aria-label="Next move" onClick={() => select(selectedPly + 1)}>Next →</button>}
      </div>
      {tools(true)}
    </>;

  const engine = away ? <p className="text-sm">Return to review to see saved engine analysis.</p> : <>
    <EnginePanel initial={selectedPly === 0} analysis={selectedPly === 0 ? game.moves[0]?.analysis : analysis} color={selectedMove?.color} mark={mark}
      line={bestLine} onPlayLine={index => openLine("best", index)} />
    {/* Very wide screens already show these links beside this panel, under the coach. */}
    {!wide && <div className="my-3">{tools(false)}</div>}
    <PositionAnalysisPanel position={analysisPosition} whiteBottom={whiteBottom} board={{
      line: line?.kind === "engine" ? { rank: line.rank, index: line.index, playing: lineRunning } : null,
      onOpen: openCandidate, onStep: index => { setRunning(false); stepLine(index); }, onPlaying: setRunning, onClose: () => setLine(null),
      onResult: setLive, onFocus: setFocus,
    }} />
  </>;

  // One sentence on how the game went: the coach's own when there is one, otherwise what the engine results show.
  const sentence = game.coaching?.summary ?? (analyzed.length === 0
    ? status === "ENGINE_RUNNING" ? "The engine is analyzing this game. You can already step through the moves." : "This game has not been analyzed yet. You can still step through the moves."
    : `${outcome ? `${outcome}. ` : ""}${keyMoments.length > 0 ? `${keyMoments.length} key ${keyMoments.length === 1 ? "moment" : "moments"} in your play. Step through the game, or jump straight to them.` : "Step through the game move by move."}`);
  const summary = <ReviewSummary game={game} marks={marks} accuracy={accuracy} phases={phases} userColor={userColor} sentence={sentence}
    graph={analyzed.length > 0 && <EvaluationGraph tall chances={chances} dots={dots} selectedPly={selectedPly} label={selectedMove ? `Move ${moveLabel}` : "Initial position"} onSelect={select} />}>
    <button type="button" className={button(true)} disabled={total === 0} onClick={start}>{selectedPly > 0 ? "Continue review" : "Start review"} <span aria-hidden="true">→</span></button>
    {(keyMoments.length > 0 || analyzed.length > 0) && <div className={styles.quietRow}>
      {keyMoments.length > 0 && <button type="button" className={`${styles.quiet} ${styles.keyLink}`} onClick={() => select(keyMoments[0].ply)}>Review key moments ({keyMoments.length})</button>}
      {analyzed.length > 0 && <button type="button" className={styles.quiet} onClick={() => show("closing")}>Skip to takeaways</button>}
    </div>}
  </ReviewSummary>;
  const closing = <ReviewClosing game={game} marks={marks} phases={phases} userColor={userColor} onSelectPly={select}>
    <Link href={practiceHref ?? "/games"} className={button(true)}>{practiceHref ? "Practice your key moments" : "Your games"} <span aria-hidden="true">→</span></Link>
    <div className={styles.quietRow}>
      <button type="button" className={`${styles.quiet} ${styles.keyLink}`} onClick={() => setView("moves")}>← Back to the moves</button>
      <button type="button" className={styles.quiet} onClick={() => show("summary")}>Game summary</button>
    </div>
  </ReviewClosing>;

  // What stays outside the panel: the owner's note on the game and everything the coach wrote.
  // Very wide screens also keep whichever of the phase cards and the summary the panel is not showing.
  const extras = <>
    {gameId && <div><NoteEditor gameId={gameId} ply={null} subject="this game" note={gameNote} onSaved={setGameNote} /></div>}
    {wide && !away && view !== "closing" && total > 0 && <ReviewClosing game={game} marks={marks} phases={phases} userColor={userColor} onSelectPly={select} />}
    {wide && !away && view !== "summary" && <ReviewSummary game={game} marks={marks} accuracy={accuracy} phases={phases} userColor={userColor} sentence={sentence} />}
    {!away && <CoachingSummaryPanel coaching={game.coaching} moves={game.moves} marks={marks} open={wide} onSelectPly={select} />}
  </>;

  const showEngine = !wide && tab === "engine";
  // With AI coaching off and nothing saved from it, the first tab is the engine-based review, not coaching.
  const tabLabel = (name: typeof tabs[number]) => name === "coaching" && !aiCoaching && !game.coaching ? "Review" : name[0].toUpperCase() + name.slice(1);
  return (
    <section className={styles.review} aria-labelledby="review-heading">
      {header}
      <div className={styles.stage} data-wide={wide ? "" : undefined} data-away={away ? "" : undefined}>
        {wide && <div className={styles.aside}>{extras}</div>}
        {boardColumn}
        <div className={styles.panel}>{view === "summary" ? summary : view === "closing" ? closing : <>
          <div className={styles.panelHead}>
            <button type="button" className={styles.back} aria-label="Back to summary" title="Back to the summary" onClick={() => show("summary")}>{icons.back}</button>
            {wide ? <span className={styles.panelTitle}>Move by move</span> : <div className={styles.tabs} role="tablist" aria-label="Review panels">
            {tabs.map(name => <button key={name} type="button" role="tab" id={`review-tab-${name}`} aria-selected={tab === name} aria-controls="review-tab-panel" tabIndex={tab === name ? 0 : -1} onClick={() => setTab(name)} onKeyDown={event => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
                event.preventDefault(); event.stopPropagation();
                const index = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (tabs.indexOf(name) + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
                setTab(tabs[index]); document.getElementById(`review-tab-${tabs[index]}`)?.focus();
              }
            }}>{tabLabel(name)}</button>)}
            </div>}
          </div>
          <div ref={topRef} id={wide ? undefined : "review-tab-panel"} role={wide ? undefined : "tabpanel"} aria-labelledby={wide ? undefined : `review-tab-${tab}`} className={styles.top}>
            {showEngine ? engine : <section className={styles.coach} aria-label={tabLabel("coaching")}>{coach}</section>}
          </div>
          <section className={styles.moves} aria-label="Moves">
            <MoveList moves={game.moves} marks={marks} notes={moveNotes} selectedPly={selectedPly} onSelect={select} className={styles.moveList}
              line={line && steps.length > 0 ? { title: line.kind === "engine" ? `Engine line ${line.rank}` : line.kind === "best" ? "Better line" : "What happens next", steps, index: line.index,
                start: line.kind === "engine" ? lineStart(line.fen) : undefined, onStep: index => { setRunning(false); stepLine(index); } } : null} />
          </section>
          {analyzed.length > 0 && <EvaluationGraph chances={chances} dots={dots} selectedPly={selectedPly} label={selectedMove ? `Move ${moveLabel}` : "Initial position"} onSelect={select} />}
          <nav aria-label="Move navigation" className={styles.nav}>
            <button type="button" aria-label="Start" title="First move" onClick={() => select(0)} disabled={!away && !line && selectedPly === 0}>{icons.first}</button>
            <button type="button" aria-label="Previous" title="Previous move (←)" onClick={() => select(selectedPly - 1)} disabled={!away && !line && selectedPly === 0}>{icons.previous}</button>
            <button type="button" aria-label="Play moves" title={autoplay ? "Pause" : "Play through the game"} aria-pressed={autoplay} disabled={total === 0} onClick={() => { if (autoplay) setPlaying(false); else { if (selectedPly >= total || away || line) select(selectedPly >= total ? 0 : selectedPly, true); setPlaying(true); } }}>{autoplay ? icons.pause : icons.play}</button>
            <button type="button" aria-label="Next" title="Next move (→)" onClick={() => select(selectedPly + 1)} disabled={!away && !line && selectedPly === total}>{icons.next}</button>
            <button type="button" aria-label="End" title="Last move" onClick={() => select(total)} disabled={!away && !line && selectedPly === total}>{icons.last}</button>
            <button type="button" className={styles.minor} aria-label="Flip board" title="Flip board" onClick={() => setFlipped(value => !value)} aria-pressed={flipped}>{icons.flip}</button>
            <button type="button" className={styles.minor} aria-label="Mute sounds" title={muted ? "Sound is off" : "Sound is on"} onClick={toggleMuted} aria-pressed={muted}>{muted ? icons.muted : icons.sound}</button>
          </nav>
        </>}</div>
        {wide && <section className={styles.aside} aria-label="Engine">{engine}</section>}
      </div>
      {!wide && <div className={styles.below}>{extras}</div>}
    </section>
  );
}
