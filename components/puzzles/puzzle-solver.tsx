"use client";

import { Chess } from "chess.js";
import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { PromotionPicker } from "@/components/chess/promotion-picker";
import { ReplayBoard } from "@/components/chess/replay-board";
import { useMoveSound } from "@/components/chess/use-move-sound";
import { LearningPractice } from "@/components/puzzles/learning-practice";
import type { DisplayMark } from "@/components/games/move-mark";
import type { ExerciseStatus } from "@/lib/learning/overview";
import type { PuzzleAction, SolverPuzzle } from "@/types/puzzle";

import styles from "@/components/learning/practice.module.css";
import { randomUuid } from "@/lib/uuid";

const buttonClass = "rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium hover:bg-[var(--surface-2)] disabled:opacity-40";
const MOVE_SETTLE_MS = 350;
/** How long a correct move keeps its tick before the reply, and a wrong move stays on the board before it slides back. */
const CORRECT_SHOWN_MS = 450;
const INCORRECT_SHOWN_MS = 1200;
const feedback: Record<string, string> = {
  UNSUPPORTED: "That move is legal, but is outside this exercise’s validated solution set. Try the authored sequence.",
  ILLEGAL: "Illegal move. The position has not changed; try again.",
  INCORRECT: "That move is legal, but it is not a solution. Try again.",
  CORRECT: "Correct! Puzzle solved.",
  ACCEPTED_ALTERNATIVE: "Correct! Your move is an accepted alternative.",
  CONTINUE: "Correct. The opponent replied automatically; find your next move.",
  ALTERNATIVE_CONTINUE: "Accepted alternative. The opponent replied automatically; find your next move.",
  HINT: "Hint saved. This solve will be marked assisted.",
  REVEALED: "Solution revealed. Retry to play it yourself; this will be an assisted solve.",
  RETRY: "Starting position restored. Try again.",
  FINISHED: "This attempt has ended. Retry to practice again.",
};
export interface LearningNavigation { chapterUrl: string; previousUrl: string | null; nextUrl: string | null; title?: string; chapterTitle?: string; number?: string; exercises?: { id: string; number: string; title: string; status: ExerciseStatus; url: string; current: boolean }[] }
export function PuzzleSolver({ initialPuzzle, nextId, learningNavigation, sessionPractice }: { sessionPractice?: { endpoint: string; locked?: boolean; onBusy?: (busy: boolean) => void; onResponse: (body: unknown) => void; comparison: ReactNode; navigation: ReactNode }; initialPuzzle: SolverPuzzle; nextId: string | null; learningNavigation?: LearningNavigation }) {
  const { play, muted, toggleMuted } = useMoveSound();
  const [puzzle, setPuzzle] = useState(initialPuzzle);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [moveText, setMoveText] = useState("");
  const [flipped, setFlipped] = useState(false);
  const [promotionMove, setPromotionMove] = useState<{ from: string; to: string; color: "w" | "b" } | null>(null);
  const submitted = useRef(false);
  // A legal move is shown at once; the saved result then confirms it, plays the reply or takes it back.
  const [optimistic, setOptimistic] = useState<{ fen: string; uci: string } | null>(null);
  const attempt = useRef<{ fen: string; uci: string } | null>(null);
  // A tick or cross on the square just played: the correct move before its reply, or a wrong move before it slides back.
  const [verdict, setVerdict] = useState<{ fen: string; uci: string; mark: DisplayMark } | null>(null);
  const verdictTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const movedAt = useRef(0);
  const [retryRequest, setRetryRequest] = useState<PuzzleAction | null>(null);
  const placementPiece = puzzle.learning?.type === "MISSING_PIECE" ? puzzle.learning.placementPiece : undefined;
  const solving = puzzle.progress.state === "SOLVING";
  const locked = pending || uncertain || !!promotionMove || !!sessionPractice?.locked;
  const displayedFen = verdict?.fen ?? optimistic?.fen ?? (puzzle.progress.state === "REVEALED" ? puzzle.solutionLine?.at(-1)?.fen ?? puzzle.currentFen : puzzle.currentFen);
  const board = new Chess(optimistic?.fen ?? puzzle.currentFen);
  useEffect(() => () => clearTimeout(verdictTimer.current), []);
  function showVerdict(next: typeof verdict, ms?: number) {
    clearTimeout(verdictTimer.current);
    setVerdict(next);
    if (next && ms) verdictTimer.current = setTimeout(() => setVerdict(null), ms);
  }

  async function transmit(action?: PuzzleAction) {
    if (submitted.current) return;
    submitted.current = true;
    setPending(true); sessionPractice?.onBusy?.(true); setError(""); setSelected(null);
    if (action) setRetryRequest(action);
    try {
      const response = await fetch(sessionPractice?.endpoint ?? (puzzle.learning ? `/api/learning/exercises/${puzzle.id}?revision=${puzzle.learning.revisionId}` : `/api/puzzles/${puzzle.id}`), action ? {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action),
      } : { cache: "no-store" });
      const body = await response.json();
      // Let the player's own move finish landing before the reply or the take-back animates.
      const settle = movedAt.current ? MOVE_SETTLE_MS - (Date.now() - movedAt.current) : 0;
      if (settle > 0) await new Promise(resolve => setTimeout(resolve, settle));
      sessionPractice?.onResponse(body);
      const tried = action?.action === "MOVE" ? attempt.current : null;
      if (body.puzzle && tried && response.ok) {
        const outcome = (body.puzzle as SolverPuzzle).progress.lastOutcome;
        if (outcome === "CONTINUE" || outcome === "ALTERNATIVE_CONTINUE") {
          // Tick the move first, then let the reply land.
          showVerdict({ ...tried, mark: "correct" });
          setOptimistic(null);
          await new Promise(resolve => setTimeout(resolve, CORRECT_SHOWN_MS));
          showVerdict(null);
        } else if (outcome === "INCORRECT" || outcome === "UNSUPPORTED") showVerdict({ ...tried, mark: "incorrect" }, INCORRECT_SHOWN_MS);
      }
      if (body.puzzle) {
        const saved: SolverPuzzle = body.puzzle;
        // The player's sound starts during the input gesture. Announce an
        // automatic reply only after the server confirms it.
        if (response.ok && action?.action === "MOVE" && saved.history.length > puzzle.history.length + 1) {
          const lastMove = saved.history.at(-1)!;
          play(lastMove.san, new Chess(lastMove.fen).isGameOver());
        }
        setPuzzle(body.puzzle); setUncertain(false); setRetryRequest(null); setMoveText("");
      }
      if (!response.ok) {
        setError(body.error?.message ?? "Could not save progress. Refresh before retrying.");
        if (!body.puzzle) setUncertain(true);
      }
    } catch {
      setError("Connection lost. Refresh saved progress or retry saving the same action.");
      setUncertain(true);
    } finally { movedAt.current = 0; attempt.current = null; setOptimistic(null); submitted.current = false; setPending(false); sessionPractice?.onBusy?.(false); }
  }
  function act(action: "MOVE" | "HINT" | "REVEAL" | "RETRY", move?: string, promotionConfirmed = false) {
    if (pending || uncertain || (promotionMove && !promotionConfirmed) || submitted.current) return false;
    showVerdict(null);
    let shown = false;
    if (action === "MOVE" && !placementPiece) {
      // Start playback before awaiting fetch so browser gesture restrictions
      // do not silence moves. Legal attempts sound even when not the solution.
      const position = new Chess(puzzle.currentFen);
      try {
        const played = position.move({ from: move!.slice(0, 2), to: move!.slice(2, 4), promotion: move!.slice(4) || "q" });
        play(played.san, position.isGameOver());
        attempt.current = { fen: position.fen(), uci: move! };
        setOptimistic(attempt.current); movedAt.current = Date.now(); shown = true;
      } catch { /* Illegal moves leave the position unchanged and stay silent. */ }
    }
    const base = { requestId: randomUuid(), expectedRevision: puzzle.progress.revision };
    void transmit(action === "MOVE" ? { ...base, action, move: move! } : { ...base, action });
    return shown;
  }
  function move(from: string, to: string) {
    if (!solving || locked) return false;
    const piece = board.get(from as Parameters<typeof board.get>[0]);
    const legalPromotion = piece?.type === "p" && board.moves({ square: from as Parameters<typeof board.get>[0], verbose: true }).some(candidate => candidate.to === to && candidate.promotion);
    if (legalPromotion) {
      setPromotionMove({ from, to, color: piece.color });
      return false;
    }
    // True keeps a dragged piece on its square while the saved result is awaited.
    return act("MOVE", from + to);
  }
  const side = puzzle.playerColor === "WHITE" ? "White" : "Black";
  const outcome = puzzle.progress.lastOutcome ?? "";
  const solved = puzzle.progress.state === "SOLVED";
  const finalMove = solved && !placementPiece ? puzzle.history.at(-1)?.uci : undefined;
  const feedbackText = pending ? "Saving progress…" : (sessionPractice && outcome === "INCORRECT" ? "That move is legal, but it is not the validated solution. Try again." : (placementPiece && outcome === "ILLEGAL" ? "Choose an empty square that leaves your king safe. Pawns cannot be placed on the first or last rank." : placementPiece && outcome === "INCORRECT" ? "That placement does not give checkmate. Try another square." : placementPiece && outcome === "UNSUPPORTED" ? "That placement is outside the book’s supplied answer. Try another square." : feedback[outcome])) ?? (placementPiece ? "Choose an empty square for the missing piece." : "Your answer is checked after you play a move.");
  const promotion = promotionMove && <PromotionPicker color={promotionMove.color} onCancel={() => { setPromotionMove(null); setSelected(null); }} onChoose={piece => {
    const coordinates = promotionMove.from + promotionMove.to + piece;
    setPromotionMove(null);
    act("MOVE", coordinates, true);
  }} />;
  const boardElement = <ReplayBoard positionLabel="Puzzle" flipped={flipped} fen={displayedFen} userColor={puzzle.playerColor}
    lastMove={verdict?.uci ?? (optimistic ? optimistic.uci : placementPiece ? undefined : puzzle.progress.state === "REVEALED" ? puzzle.solutionLine?.at(-1)?.uci : puzzle.history.at(-1)?.uci)}
    mark={verdict?.mark ?? (finalMove && !optimistic ? "correct" : null)} selectedSquare={selected}
    hintSquare={learningNavigation && solving && !verdict ? puzzle.hintSquare : null}
    onMove={solving && !locked && !placementPiece && !verdict ? move : undefined}
    onSquareClick={solving && !locked ? square => {
      if (verdict) showVerdict(null);
      if (placementPiece) { act("MOVE", `${placementPiece}@${square}`); return; }
      const piece = board.get(square as Parameters<typeof board.get>[0]);
      if (piece?.color === board.turn()) { setSelected(square); setError(""); }
      else if (selected) move(selected, square);
    } : undefined} />;
  const moveEntry = solving && <details className={learningNavigation ? styles.entry : "mt-3"} open={learningNavigation ? undefined : true}><summary>{placementPiece ? "Place by square" : "Move entry and promotion"}</summary>
    <p className="mt-2 text-sm text-[var(--fg-2)]">{placementPiece ? "Click an empty square to add the specified piece, or enter its square below." : "Drag a piece, select its square and destination, or enter move coordinates. When a pawn reaches the last rank, choose its promotion piece."}</p>
    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event => {
      event.preventDefault();
      const input = moveText.trim().toLowerCase();
      if (placementPiece) {
        if (!/^[a-h][1-8]$/.test(input)) { setError("Enter a square such as g6."); return; }
        act("MOVE", `${placementPiece}@${input}`); return;
      }
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(input)) { setError("Enter a move such as e2e4 or a7a8n."); return; }
      if (input.length === 5) act("MOVE", input);
      else move(input.slice(0, 2), input.slice(2, 4));
    }}>
      <label className="text-sm">{placementPiece ? "Placement square" : "Move coordinates"}<input disabled={locked} className="ml-2 w-28 rounded border p-2" value={moveText} onChange={event => setMoveText(event.target.value)} placeholder={placementPiece ? "g6" : "e2e4"} /></label>
      <button disabled={locked} className={buttonClass}>{placementPiece ? "Check placement" : "Check move"}</button>
    </form>
  </details>;
  const recovery = <>
    {error && <p role="alert" className="text-sm text-[var(--status-error)]">{error}</p>}
    {uncertain && <div className="flex flex-wrap gap-2">
      <button type="button" disabled={pending} className={buttonClass} onClick={() => void transmit()}>Refresh saved progress</button>
      {retryRequest && <button type="button" disabled={pending} className={buttonClass} onClick={() => void transmit(retryRequest!)}>Retry saving action</button>}
    </div>}
  </>;
  if (learningNavigation) return <>{promotion}<LearningPractice puzzle={puzzle} navigation={learningNavigation} side={side} feedbackText={feedbackText} placementPiece={placementPiece}
    board={boardElement} moveEntry={moveEntry} recovery={recovery} locked={locked} solving={solving} pending={pending}
    muted={muted} onToggleMuted={toggleMuted} onFlip={() => setFlipped(value => !value)} onAction={action => act(action)} /></>;
  return <>
    {promotion}
    <section aria-label="Puzzle practice" aria-busy={pending} className={`mt-6 grid min-w-0 gap-6 lg:grid-cols-[min(60%,max(560px,calc(100dvh_-_220px)))_minmax(0,560px)] lg:justify-center ${styles.flanked}`}>
    <div className="min-w-0">
      {boardElement}
      <button type="button" className={`${buttonClass} mt-3`} onClick={toggleMuted} aria-pressed={muted} aria-label="Mute sounds">Sound: {muted ? "off" : "on"}</button><p className="mt-3 text-sm">{side} to play · {puzzle.maxPlayerMoves === 1 ? "Find one strong move." : `Find the tactical sequence · up to ${puzzle.maxPlayerMoves} of your moves.`}</p>
      {puzzle.history.length > 0 && <p aria-label="Played sequence" className="mt-2 text-sm">Played: {puzzle.history.map(move => move.san).join(" → ")}</p>}
      {moveEntry}
    </div>
    <div className={`space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 ${styles.flankedPanels}`}>
      <div className="space-y-4">
      <h2 className="text-lg font-semibold">{puzzle.learning?.objective ?? "Find the better move"}</h2>
      {puzzle.learning?.prompt && <p className="text-sm">{puzzle.learning.prompt}</p>}
      {puzzle.learning?.hint && <div className={styles.hint}><p className={styles.label}>Hint</p><p>{puzzle.learning.hint}</p></div>}
      {puzzle.learning?.publishedSolution && <div className={styles.solution}><p className={styles.label}>Book solution</p><p>{puzzle.learning.publishedSolution}</p></div>}
      <p role="status" aria-label="Puzzle feedback" className="text-sm" aria-live="polite">{feedbackText}</p>
      {puzzle.hintSquare && <p className="text-sm">Hint: {placementPiece ? "place the missing piece on" : "move the piece on"} <strong>{puzzle.hintSquare}</strong>.</p>}
      {puzzle.solutionLine && <p className="text-sm">Solution: <strong>{puzzle.solutionLine.map(move => move.san).join(" → ")}</strong></p>}
      {puzzle.goal && <p className="text-sm">{puzzle.goal === "mate" ? "Checkmate reached." : puzzle.goal === "terminal" ? "The game has ended." : "Validated sequence complete. This puzzle ends here; the game may continue."}</p>}
      <p className="text-sm">{placementPiece ? "Placements tried" : "Moves tried"}: {puzzle.progress.moveAttempts}</p>
      <p className="text-sm">{puzzle.progress.assisted ? "Assisted practice: you have used help or already seen the solution." : "No hints or reveals used."}</p>
      {!sessionPractice && puzzle.progress.completedAt && <p className="text-sm font-semibold">First completion saved · {puzzle.progress.completionAssisted ? "Assisted" : "Unassisted"}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={locked || !solving} className={buttonClass} onClick={() => act("HINT")}>Hint</button>
        <button type="button" disabled={locked || !solving} className={buttonClass} onClick={() => act("REVEAL")}>Reveal solution</button>
        <button type="button" disabled={locked || (!!sessionPractice && !solving)} className={buttonClass} onClick={() => act("RETRY")}>Retry puzzle</button>
      </div>
      <p className="text-xs text-[var(--fg-3)]">{sessionPractice ? "Retrying preserves mistakes and assistance. Start another session for a fresh attempt." : "Hints and reveals are saved. Retrying keeps that assistance and your first completion history."}</p>
      {recovery}
      </div>
      {puzzle.learning?.explanation && <section className={styles.card}><h2 className="mb-2 text-sm font-semibold">Explanation</h2><p>{puzzle.learning.explanation}</p></section>}
      {sessionPractice?.comparison}
      <nav aria-label="Puzzle navigation" className="flex flex-col gap-3 text-sm">
        {sessionPractice ? sessionPractice.navigation : <>
        {nextId ? <Link className="font-semibold underline" href={`/puzzles/${nextId}`}>Next puzzle →</Link> : <Link className="font-semibold underline" href={`/puzzles?game=${puzzle.gameId}`}>Back to this game’s puzzles</Link>}
        <Link className="underline" href={`/games/${puzzle.gameId}?ply=${puzzle.sourcePly}`}>Return to source review</Link>
        <Link className="underline" href="/puzzles">All puzzles</Link>
        </>}
      </nav>
    </div>
  </section></>;
}
