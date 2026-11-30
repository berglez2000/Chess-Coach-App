"use client";

import styles from "./game-review.module.css";
import { Chess } from "chess.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ChessColor } from "@/types/game";
import type { AnalysisStatus, ReviewGame } from "@/types/saved-game";
import { gameAccuracy } from "@/lib/analysis/accuracy";
import { PositionAnalysisPanel } from "@/components/analysis/position-panel";
import { ExplorationBoard } from "@/components/chess/exploration-board";
import { PracticeBoard } from "@/components/chess/practice-board";
import { ReplayBoard } from "@/components/chess/replay-board";
import { CapturedPieces } from "@/components/chess/captured-pieces";
import { useMoveSound } from "@/components/chess/use-move-sound";
import { EvaluationBar } from "@/components/chess/evaluation-bar";
import { EnginePanel } from "./engine-panel";
import { MoveList } from "./move-list";
import { MoveQualityBadge } from "./move-quality-badge";
import { CoachingPanel } from "./coaching-panel";
import { CoachingSummaryPanel } from "./coaching-summary-panel";
import { NoteEditor } from "./note-editor";
import { useMediaQuery } from "@/components/ui/use-media-query";

/** Mount a fresh review for each imported game. Selected ply owns all replay state. Notes can be written only for a saved game (`gameId`). */
export function GameReview({ game, gameId, userColor, status, initialPly = 0 }: { game: ReviewGame; gameId?: string; userColor: ChessColor; status: AnalysisStatus; initialPly?: number }) {
  const { play, muted, toggleMuted } = useMoveSound();
  const [selectedPly, setSelectedPly] = useState(() => Math.max(0, Math.min(game.moves.length, Number.isInteger(initialPly) ? initialPly : 0)));
  const [exploration, setExploration] = useState<string | null>(null);
  // Starting FEN of a practice game against the engine. Like exploration, it leaves the recorded game.
  const [practice, setPractice] = useState<string | null>(null);
  const away = exploration ?? practice;
  const [gameNote, setGameNote] = useState(game.note ?? "");
  const [moveNotes, setMoveNotes] = useState<Record<number, string>>(() => Object.fromEntries(game.moves.flatMap(move => move.note ? [[move.ply, move.note]] : [])));
  const [preview, setPreview] = useState(false);
  const [tab, setTab] = useState("coaching");
  const [filter, setFilter] = useState("all");
  const [flipped, setFlipped] = useState(false);
  // Very wide screens have room for every panel at once: game details and coaching left of the board, moves and engine right of it.
  const wide = useMediaQuery("(min-width: 2000px)");
  const selectedMove = selectedPly === 0 ? null : game.moves[selectedPly - 1];
  const analysis = selectedPly === 0 ? game.moves[0]?.analysis : selectedMove?.analysis;
  let previewFen: string | null = null;
  let previewUci: string | undefined;
  if (analysis?.bestMoveSan) {
    try {
      const position = new Chess(selectedMove?.fenBefore ?? game.initialFen);
      const move = position.move(analysis.bestMoveSan);
      previewFen = position.fen();
      previewUci = move.from + move.to;
    } catch { /* A stale saved suggestion must not interrupt replay. */ }
  }
  const fen = preview && previewFen ? previewFen : selectedMove?.fenAfter ?? game.initialFen;
  const positionEnded = useMemo(() => { try { return new Chess(selectedMove?.fenAfter ?? game.initialFen).isGameOver(); } catch { return true; } }, [selectedMove, game.initialFen]);
  const total = game.moves.length;
  const analyzed = game.moves.filter(move => move.analysis);
  const critical = analyzed.filter(move => move.analysis?.quality === "mistake" || move.analysis?.quality === "blunder" || move.analysis?.quality === "inaccuracy");
  const mixedRuns = new Set(analyzed.map(move => move.analysis!.runId)).size > 1;
  // A partly analyzed game would rate only the moves reached so far.
  const accuracy = useMemo(() => game.moves.length > 0 && game.moves.every(move => move.analysis) ? gameAccuracy(game.moves) : null, [game.moves]);
  const select = useCallback((ply: number) => {
    const next = Math.max(0, Math.min(total, ply));
    if (next !== selectedPly || preview) {
      // Backward navigation uses the ordinary move sound, rather than announcing
      // a capture or game ending that is being undone.
      play(next > selectedPly ? game.moves[next - 1]?.san ?? "" : "",
        next > selectedPly && next === total && game.metadata.result !== "*");
    }
    setExploration(null);
    setPractice(null);
    setPreview(false);
    setSelectedPly(next);
  }, [total, selectedPly, preview, play, game.moves, game.metadata.result]);
  const buttonClass = "rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium hover:bg-[var(--surface-2)] disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (away) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable) return;
      e.preventDefault();
      select(selectedPly + (e.key === "ArrowRight" ? 1 : -1));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [select, selectedPly, away]);
  const { metadata } = game;
  const details = game.details ?? {};
  const time = metadata.timeControl?.match(/^(\d+)(?:\+(\d+))?$/);
  const timeLabel = time ? `${Number(time[1]) / 60} min${time[2] ? ` + ${time[2]} sec` : ""}` : metadata.timeControl;
  const openingName = metadata.openingName ?? details.openingName;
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
  const annotationCounts = (color: ChessColor) => {
    const counts = new Map<string, number>();
    for (const move of game.moves) if (move.color === color && move.pgnAnnotation) counts.set(move.pgnAnnotation, (counts.get(move.pgnAnnotation) ?? 0) + 1);
    return ["!!", "!", "!?", "?!", "?", "??"].filter(symbol => counts.has(symbol)).map(symbol => `${symbol} ×${counts.get(symbol)}`).join(" · ");
  };
  const hasPgnAnnotations = game.moves.some(move => move.pgnAnnotation);
  const filteredMoves = filter === "all" ? game.moves : game.moves.filter(move => move.analysis?.quality === filter);
  const whiteBottom = (userColor === "WHITE") !== flipped;
  const clockAt = (color: ChessColor) => {
    const latest = game.moves.slice(0, selectedPly).findLast(move => move.color === color);
    return latest?.clockSeconds;
  };
  const player = (color: ChessColor) => {
    const seconds = clockAt(color);
    const rating = color === "WHITE" ? metadata.whiteRating : metadata.blackRating;
    const name = color === "WHITE" ? metadata.whiteName ?? "White" : metadata.blackName ?? "Black";
    return <div role="group" className={styles.player} aria-label={`${color === "WHITE" ? "White" : "Black"} player`}>
      <span className={`${styles.avatar} ${color === "BLACK" ? styles.blackAvatar : ""}`} aria-hidden="true">{color === "WHITE" ? "W" : "B"}</span>
      <strong>{name}</strong>{rating !== undefined && <span className={styles.rating}>({rating})</span>}
      <CapturedPieces fen={fen} startFen={game.initialFen} color={color} />
      {seconds !== undefined && !preview && <span className={styles.clock} aria-label={`${name} clock`}>{seconds >= 3600 ? `${Math.floor(seconds / 3600)}:` : ""}{seconds >= 3600 ? String(Math.floor(seconds / 60) % 60).padStart(2, "0") : Math.floor(seconds / 60)}:{String(Math.floor(seconds % 60)).padStart(2, "0")}</span>}
    </div>;
  };
  const userMoves = game.moves.filter(move => move.color === userColor);
  const nextCritical = critical.find(move => move.ply > selectedPly) ?? critical[0];

  const header = (
      <header className={styles.header}>
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--fg-3)]">Game review</p>
      <h1 id="review-heading" className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{metadata.whiteName ?? "White"} <span className="font-normal text-[var(--fg-3)]">vs.</span> {metadata.blackName ?? "Black"}</h1>
      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[var(--fg-2)]">
        <div><dt className="inline font-semibold">Result: </dt><dd className="inline">{metadata.result}{outcome ? ` · ${outcome}` : ""}</dd></div>
        {metadata.termination && <div><dt className="inline font-semibold">Ending: </dt><dd className="inline">{metadata.termination}</dd></div>}
        {metadata.playedAt && <div><dt className="inline font-semibold">Date: </dt><dd className="inline">{metadata.playedAt.slice(0, 10)}</dd></div>}
        {(openingName || metadata.eco) && <div><dt className="inline font-semibold">Opening: </dt><dd className="inline">{details.openingUrl && openingName ? <a href={details.openingUrl} target="_blank" rel="noopener noreferrer" className="underline">{openingName}</a> : openingName}{metadata.eco ? `${openingName ? " " : ""}(${metadata.eco})` : ""}</dd></div>}
        {metadata.timeControl && <div><dt className="inline font-semibold">Time control: </dt><dd className="inline">{timeLabel}</dd></div>}
        <div><dt className="inline font-semibold">Length: </dt><dd className="inline">{Math.ceil(total / 2)} moves{durationLabel ? ` · ${durationLabel}` : ""}</dd></div>
        {accuracy && <div><dt className="inline font-semibold">Accuracy: </dt><dd className="inline">{(["WHITE", "BLACK"] as const).flatMap(color => accuracy[color] === null ? [] : [`${color === "WHITE" ? "White" : "Black"} ${accuracy[color].toFixed(1)}%`]).join(" · ")}</dd></div>}
        {ratingGap !== null && <div><dt className="inline font-semibold">Rating gap: </dt><dd className="inline">{ratingGap === 0 ? "Even" : `Opponent ${ratingGap > 0 ? "+" : "−"}${Math.abs(ratingGap)}`}</dd></div>}
        {(metadata.event || details.sourceSite) && <div><dt className="inline font-semibold">Event: </dt><dd className="inline">{[metadata.event, details.sourceSite].filter(Boolean).join(" · ")}</dd></div>}
        {details.gameUrl && <div><dt className="sr-only">Original game</dt><dd className="inline"><a href={details.gameUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline">View original game ↗</a></dd></div>}
      </dl>
      <p className={styles.status} data-complete={analyzed.length === total}>Saved analysis: {analyzed.length} of {total} moves{analyzed.length > 0 && analyzed.length < total ? " (partial)" : ""}.</p>
      {mixedRuns && <p className="mt-2 text-sm">These results include multiple analysis runs. A retry may still be incomplete.</p>}
      {gameId && <div className="mt-4"><NoteEditor gameId={gameId} ply={null} subject="this game" note={gameNote} onSaved={setGameNote} /></div>}
      </header>
  );
  const keyMoment = critical.length > 0 && <div className={styles.keyMoment}>
        <button type="button" className="rounded-xl bg-[var(--green)] px-5 py-3 text-sm font-semibold text-[var(--on-green)] hover:bg-[var(--green-hover)]" onClick={() => { setFilter("all"); select(nextCritical.ply); }}>
          {selectedPly === 0 ? "Review key moments" : "Next key moment"} →
        </button>
        <span className="text-sm text-[var(--fg-3)]">{critical.length} moments to learn from · Both players</span>
      </div>;
  const boardPanel = (
        <div className={styles.boardPanel}>
          {!wide && keyMoment}
          {practice ? <PracticeBoard key={practice} startFen={practice} gameStartFen={game.initialFen} userColor={userColor} flipped={flipped} onSound={play} onExit={() => setPractice(null)} />
          : exploration ? <ExplorationBoard key={exploration} startFen={exploration} gameStartFen={game.initialFen} userColor={userColor} flipped={flipped} onExit={() => setExploration(null)} /> : <>
          {player(whiteBottom ? "BLACK" : "WHITE")}
          <div className="flex items-stretch gap-2 sm:gap-3">
            <EvaluationBar evaluation={preview ? null : selectedPly === 0 ? game.moves[0]?.analysis?.before : selectedMove?.analysis?.after}
              whiteBottom={(userColor === "WHITE") !== flipped} />
            <ReplayBoard fen={fen} userColor={userColor} flipped={flipped} lastMove={preview ? previewUci : selectedMove?.uci}
              moveQuality={preview ? undefined : selectedMove?.analysis?.quality ?? selectedMove?.coaching?.classification} />
          </div>
          {player(whiteBottom ? "WHITE" : "BLACK")}
          {preview && <p role="status" className="mt-3 rounded-lg bg-[var(--green-subtle)] p-3 text-sm">Suggested move: {analysis?.bestMoveSan} · Preview from before the played move</p>}
          <p className="mt-3 text-sm" aria-live="polite" aria-atomic="true">
            {selectedMove ? `Move ${selectedMove.moveNumber}${selectedMove.color === "WHITE" ? "." : "..."} ${selectedMove.san}` : "Initial position"}
            {` · Half-move ${selectedPly} of ${total}`}
            {selectedMove && timeSpent(selectedPly) !== undefined && ` · ${timeSpent(selectedPly)} s spent`}
          </p>
          {selectedMove && !preview && <div className="mt-2" aria-live="polite" aria-atomic="true"><MoveQualityBadge quality={selectedMove.analysis?.quality ?? selectedMove.coaching?.classification} showLabel /></div>}
          <p className="mt-1 text-sm text-[var(--fg-3)]">{fen.split(" ")[1] === "w" ? "White" : "Black"} to play · Use ← → to navigate</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={buttonClass} onClick={() => { setPreview(false); setExploration(selectedMove?.fenAfter ?? game.initialFen); }}>Explore position</button>
            <button type="button" className={buttonClass} disabled={positionEnded} title={positionEnded ? "The game is over in this position" : undefined} onClick={() => { setPreview(false); setPractice(selectedMove?.fenAfter ?? game.initialFen); }}>Play on against the engine</button>
          </div>
          </>}
          <p className="mt-2 text-xs text-[var(--fg-3)]">Right-drag to draw an arrow · Shift + right-drag for blue · Repeat to remove · Left-click the board to clear</p>
          <nav aria-label="Move navigation" className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={buttonClass} onClick={() => select(0)} disabled={!away && selectedPly === 0}>Start</button>
            <button type="button" className={buttonClass} onClick={() => select(selectedPly - 1)} disabled={!away && selectedPly === 0}>Previous</button>
            <button type="button" className={buttonClass} onClick={() => select(selectedPly + 1)} disabled={!away && selectedPly === total}>Next</button>
            <button type="button" className={buttonClass} onClick={() => select(total)} disabled={!away && selectedPly === total}>End</button>
            <button type="button" className={buttonClass} onClick={() => setFlipped(f => !f)} aria-pressed={flipped}>Flip board</button>
            <button type="button" className={buttonClass} onClick={toggleMuted} aria-pressed={muted} aria-label="Mute sounds">Sound: {muted ? "off" : "on"}</button>
          </nav>
        </div>
  );
  const enginePanels = away ? <p className="p-5 text-sm">Return to review to see saved engine analysis.</p>
    : <><EnginePanel initial={selectedPly === 0} analysis={analysis} /><PositionAnalysisPanel position={preview ? { startFen: fen, moves: [] } : { startFen: game.initialFen, moves: game.moves.slice(0, selectedPly).map(move => move.uci) }} whiteBottom={whiteBottom} /></>;
  const coaching = away ? <p className="rounded-2xl bg-[var(--surface)] p-5 text-sm">{practice ? "Recorded evaluations and coaching are hidden while you play against the engine. Select a game move to leave the practice game, or return to review to restore your selected position." : "Recorded evaluations and coaching are hidden during exploration. Select a game move to leave the variation, or return to review to restore your selected position."}</p> : <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <p className="text-xs font-semibold uppercase tracking-widest text-[var(--fg-3)]">{selectedMove ? `What happened · ${selectedMove.moveNumber}${selectedMove.color === "WHITE" ? "." : "…"} ${selectedMove.san}` : "Your move-by-move guide"}</p>
            {selectedMove && (selectedMove.pgnAnnotation || selectedMove.pgnComment) && <p className="mt-3 rounded-lg bg-[var(--surface-2)] p-3 text-sm"><span className="font-semibold">From your PGN: </span>{selectedMove.pgnAnnotation && <span className="font-mono font-semibold">{selectedMove.san}{selectedMove.pgnAnnotation} </span>}{selectedMove.pgnComment}</p>}
            {selectedMove ? <CoachingPanel coaching={selectedMove.coaching} status={status} /> : <p className="mt-3 text-sm leading-relaxed">Select a move or review the key moments to see what happened, why it matters, and what to try next.</p>}
            {gameId && selectedMove && <div className="mt-4 border-t border-[var(--border)] pt-4">
              <NoteEditor key={selectedMove.ply} gameId={gameId} ply={selectedMove.ply} subject={`${selectedMove.moveNumber}${selectedMove.color === "WHITE" ? "." : "…"} ${selectedMove.san}`} note={moveNotes[selectedMove.ply] ?? ""} onSaved={note => setMoveNotes(notes => ({ ...notes, [selectedMove.ply]: note }))} />
            </div>}
            {analysis?.bestMoveSan && <div className="mt-4 border-t border-[var(--border)] pt-4">
              <p className="text-sm font-semibold">{selectedMove && selectedMove.san !== analysis.bestMoveSan ? "Try instead" : "Engine suggestion"}: {analysis.bestMoveSan}</p>
              {previewFen && <button type="button" className={`${buttonClass} mt-2 mr-2`} onClick={() => { setPreview(false); setExploration(selectedMove?.fenBefore ?? game.initialFen); }}>Try the better move</button>}
              {previewFen && <button type="button" className={`${buttonClass} mt-2`} aria-pressed={preview} onClick={() => { if ((preview ? selectedMove?.fenAfter ?? game.initialFen : previewFen) !== fen) play(preview ? "" : analysis.bestMoveSan ?? ""); setPreview(value => !value); }}>{preview ? "Return to game" : "Show on board"}</button>}
            </div>}

            {/* The wide layout shows the engine panel beside the board instead. */}
            {!wide && <details className="mt-4 border-t border-[var(--border)] pt-4"><summary className="cursor-pointer text-sm font-medium">Engine details</summary><EnginePanel initial={selectedPly === 0} analysis={analysis} /></details>}
          </div>;
  const moves = (
          <div className={styles.moves}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{away ? "Recorded game moves" : "Moves"}</h3><label className="text-sm"><span className="sr-only">Filter moves</span><select className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-2" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All moves</option><option value="inaccuracy">Inaccuracies</option><option value="mistake">Mistakes</option><option value="blunder">Blunders</option></select></label></div>
            {filteredMoves.length > 0 ? <MoveList moves={filteredMoves} notes={moveNotes} selectedPly={selectedPly} onSelect={select} /> : <p className="py-6 text-center text-sm text-[var(--fg-3)]">No moves match this filter.</p>}
          </div>
  );
  const summary = <>
      {!away && <section className={styles.summary} aria-label="Game summary">
        <div className={styles.summaryHeading}><h3>Game summary</h3><span>Your move quality as {userColor === "WHITE" ? "White" : "Black"}</span></div>
        {accuracy && <div className={styles.accuracy}>{(["WHITE", "BLACK"] as const).map(color => accuracy[color] !== null && <div key={color} role="group" aria-label={`${color === "WHITE" ? "White" : "Black"} accuracy`}>
          <span className={`${styles.avatar} ${color === "BLACK" ? styles.blackAvatar : ""}`} aria-hidden="true">{color === "WHITE" ? "W" : "B"}</span>
          <span>{color === "WHITE" ? metadata.whiteName ?? "White" : metadata.blackName ?? "Black"}{color === userColor ? " (you)" : ""}<small>Accuracy</small></span>
          <strong>{accuracy[color].toFixed(1)}%</strong>
        </div>)}</div>}
        {accuracy && <p className="mt-2 text-xs text-[var(--fg-3)]">Accuracy rates from 0 to 100 how well each player&apos;s moves kept their winning chances, according to the engine.</p>}
        <div className={styles.qualities}>{(["normal", "inaccuracy", "mistake", "blunder", "unknown", "pending"] as const).map(quality => <div key={quality}><MoveQualityBadge quality={quality === "pending" ? undefined : quality} showLabel /><strong>{userMoves.filter(move => (move.analysis?.quality ?? "pending") === quality).length}</strong></div>)}</div>
        {hasPgnAnnotations && <p className="mt-3 text-sm text-[var(--fg-2)]"><span className="font-semibold">PGN annotations: </span>{(["WHITE", "BLACK"] as const).map(color => `${color === "WHITE" ? metadata.whiteName ?? "White" : metadata.blackName ?? "Black"}: ${annotationCounts(color) || "none"}`).join(" — ")}</p>}
      </section>}
      {!away && <CoachingSummaryPanel coaching={game.coaching} moves={game.moves} status={status} onSelectPly={select} />}
  </>;

  if (wide) return (
    <section className={`${styles.review} ${styles.columns}`} aria-labelledby="review-heading">
      <div className={styles.side}>
        {header}
        <section className={styles.panel} aria-label="Coaching">{coaching}</section>
      </div>
      {boardPanel}
      <div className={styles.side}>
        <section className={styles.panel} aria-label="Moves">{keyMoment}{moves}</section>
        <section className={styles.panel} aria-label="Engine">{enginePanels}</section>
      </div>
      <div className={styles.below}>{summary}</div>
    </section>
  );
  return (
    <section className={styles.review} aria-labelledby="review-heading">
      {header}
      <div className={styles.layout}>
        {boardPanel}
        <div className={styles.sidePanel}>
          <div className={styles.tabs} role="tablist" aria-label="Review panels">
            {["coaching", "moves", "engine"].map(name => <button key={name} type="button" role="tab" id={`review-tab-${name}`} aria-selected={tab === name} aria-controls="review-tab-panel" tabIndex={tab === name ? 0 : -1} onClick={() => setTab(name)} onKeyDown={event => {
              const names = ["coaching", "moves", "engine"];
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
                event.preventDefault(); event.stopPropagation();
                const index = event.key === "Home" ? 0 : event.key === "End" ? 2 : (names.indexOf(name) + (event.key === "ArrowRight" ? 1 : 2)) % 3;
                setTab(names[index]); document.getElementById(`review-tab-${names[index]}`)?.focus();
              }
            }}>{name[0].toUpperCase() + name.slice(1)}</button>)}
          </div>
          <div id="review-tab-panel" role="tabpanel" aria-labelledby={`review-tab-${tab}`} className={styles.panelContent}>
          {tab === "engine" && enginePanels}
          {tab === "coaching" && coaching}
          {moves}
          </div>
        </div>
      </div>
      {summary}
    </section>
  );
}
