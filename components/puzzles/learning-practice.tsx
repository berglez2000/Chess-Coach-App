"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { SolverPuzzle } from "@/types/puzzle";
import type { LearningNavigation } from "@/components/puzzles/puzzle-solver";
import styles from "@/components/learning/practice.module.css";

type Tone = "idle" | "hinted" | "wrong" | "right" | "solved" | "revealed";
const tones: Record<string, { tone: Tone; title: string }> = {
  ILLEGAL: { tone: "wrong", title: "Illegal move" },
  INCORRECT: { tone: "wrong", title: "Incorrect" },
  UNSUPPORTED: { tone: "wrong", title: "Not the book move" },
  CONTINUE: { tone: "right", title: "Correct — keep going" },
  ALTERNATIVE_CONTINUE: { tone: "right", title: "Good — keep going" },
  CORRECT: { tone: "solved", title: "Solved!" },
  ACCEPTED_ALTERNATIVE: { tone: "solved", title: "Solved!" },
  HINT: { tone: "hinted", title: "Hint" },
};
const symbols: Record<Tone, string> = { idle: "", hinted: "💡", wrong: "✗", right: "✓", solved: "✓", revealed: "i" };

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The learning exercise screen: the board beside one coach panel, after Chess.com's puzzle screen. */
export function LearningPractice({ puzzle, navigation, side, feedbackText, placementPiece, board, moveEntry, recovery, locked, solving, pending, muted, onToggleMuted, onFlip, onAction }: {
  puzzle: SolverPuzzle; navigation: LearningNavigation; side: "White" | "Black"; feedbackText: string; placementPiece?: string;
  board: ReactNode; moveEntry: ReactNode; recovery: ReactNode; locked: boolean; solving: boolean; pending: boolean;
  muted: boolean; onToggleMuted: () => void; onFlip: () => void; onAction: (action: "HINT" | "REVEAL" | "RETRY") => void;
}) {
  const [seconds, setSeconds] = useState(0);
  const next = useRef<HTMLAnchorElement>(null);
  const learning = puzzle.learning ?? { objective: "Find the best move", prompt: "", hint: null, publishedSolution: null, explanation: null };
  const state = puzzle.progress.state;
  const { tone, title } = state === "REVEALED" ? { tone: "revealed" as const, title: "Solution" } : state === "SOLVED" ? tones.CORRECT : tones[puzzle.progress.lastOutcome ?? ""] ?? { tone: "idle" as const, title: `${side} to move` };
  const finished = !solving;
  // The current exercise follows the live attempt, so a solve shows in the strip at once.
  const exercises = (navigation.exercises ?? []).map(exercise => exercise.current && puzzle.progress.completedAt ? { ...exercise, status: puzzle.progress.completionAssisted ? "assisted" as const : "clean" as const } : exercise);
  const done = exercises.filter(exercise => exercise.status === "clean" || exercise.status === "assisted").length;

  useEffect(() => {
    if (!solving) return;
    const timer = setInterval(() => setSeconds(value => value + 1), 1000);
    return () => clearInterval(timer);
  }, [solving]);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select")) return;
      if (event.key === "ArrowRight" && finished) next.current?.click();
      if (event.key.toLowerCase() === "h" && solving && !locked) onAction("HINT");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finished, solving, locked, onAction]);

  return <section aria-label="Puzzle practice" aria-busy={pending} className={styles.solver}>
    <div className={styles.boardPanel}>
      <p className={styles.mobileTask}><span className={`${styles.sideChip} ${side === "Black" ? styles.blackChip : ""}`} aria-hidden="true" />{placementPiece ? "Place the missing piece" : `${side} to move`} · {learning.objective}</p>
      {board}
    </div>
    <div className={styles.panel}>
      <header className={styles.panelHead}>
        <p className={styles.eyebrow}>{navigation.chapterTitle} · Exercise {navigation.number}</p>
        <h1>{navigation.title}</h1>
        <span className={styles.objective}>{learning.objective}</span>
      </header>

      <div className={styles.coach}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the shared piece art, decorative */}
        <img className={styles.avatar} src={`/images/${side === "White" ? "w" : "b"}k.png`} alt="" />
        <div className={`${styles.bubble} ${styles[tone]}`}>
          <p className={styles.bubbleTitle}>
            {tone === "idle" ? <span className={`${styles.sideChip} ${side === "Black" ? styles.blackChip : ""}`} aria-hidden="true" /> : <span className={styles.badge} aria-hidden="true">{symbols[tone]}</span>}
            {title}
          </p>
          <p role="status" aria-label="Puzzle feedback" aria-live="polite" className={styles.bubbleText}>
            {tone === "idle" && !puzzle.progress.lastOutcome && !pending ? learning.prompt || feedbackText : feedbackText}
          </p>
          {puzzle.hintSquare && solving && <p className={styles.bubbleText}>Hint: {placementPiece ? "place the missing piece on" : "move the piece on"} <strong>{puzzle.hintSquare}</strong>.</p>}
          {learning.hint && (puzzle.hintSquare || finished) && <p className={styles.bubbleNote}>{learning.hint}</p>}
          {finished && <div className={styles.answer}>
            {learning.publishedSolution ? <><p className={styles.label}>Book solution</p><p className={styles.line}>{learning.publishedSolution}</p></>
              : puzzle.solutionLine && <><p className={styles.label}>Solution</p><p className={styles.line}>{puzzle.solutionLine.map(move => move.san).join(" → ")}</p></>}
            {learning.explanation && <p>{learning.explanation}</p>}
            {puzzle.goal && state === "SOLVED" && <p className={styles.bubbleNote}>{puzzle.goal === "mate" ? "Checkmate reached." : puzzle.goal === "terminal" ? "The game has ended." : "Validated sequence complete. This puzzle ends here; the game may continue."}</p>}
          </div>}
        </div>
      </div>

      {puzzle.history.length > 0 && <p aria-label="Played sequence" className={styles.played}>Played: {puzzle.history.map(move => move.san).join(" → ")}</p>}

      {exercises.length > 0 && <div className={styles.progress}>
        <div className={styles.progressHead}><span>{navigation.chapterTitle}</span><strong>{done} / {exercises.length}</strong></div>
        <div className={styles.bar}><span style={{ width: `${done / exercises.length * 100}%` }} /></div>
        <nav aria-label="Chapter exercises" className={styles.dots}>
          {exercises.map(exercise => <Link key={exercise.id} href={exercise.url} title={`${exercise.number}. ${exercise.title}`} aria-label={`Exercise ${exercise.number}: ${exercise.title}`}
            aria-current={exercise.current ? "page" : undefined} className={`${styles.dot} ${styles[exercise.status]}`} />)}
        </nav>
      </div>}

      <div className={styles.spacer} />

      <div className={styles.meta}>
        {(solving || seconds > 0) && <span aria-label="Time on this attempt">⏱ {clock(seconds)}</span>}
        <span>{placementPiece ? "Placements tried" : "Moves tried"}: {puzzle.progress.moveAttempts}</span>
        {puzzle.progress.completedAt ? <span className={styles.completion}>First completion saved · {puzzle.progress.completionAssisted ? "Assisted" : "Unassisted"}</span>
          : puzzle.progress.assisted && <span>Help used · this solve counts as assisted</span>}
      </div>
      {recovery}

      <div className={styles.actions}>
        {solving ? <>
          <button type="button" disabled={locked} onClick={() => onAction("HINT")} title="Shortcut: H">💡 Show hint</button>
          <button type="button" disabled={locked} onClick={() => onAction("REVEAL")}>Reveal solution</button>
          {puzzle.history.length > 0 && <button type="button" disabled={locked} className={styles.iconButton} onClick={() => { setSeconds(0); onAction("RETRY"); }} aria-label="Retry puzzle" title="Retry puzzle">↺</button>}
        </> : <>
          <button type="button" disabled={locked} className={styles.iconButton} onClick={() => { setSeconds(0); onAction("RETRY"); }} aria-label="Retry puzzle" title="Retry puzzle">↺</button>
          {navigation.nextUrl ? <Link ref={next} className={styles.next} href={navigation.nextUrl} title="Shortcut: →">Next exercise →</Link>
            : <Link ref={next} className={styles.next} href={navigation.chapterUrl}>Chapter complete — back to chapter</Link>}
        </>}
      </div>

      <div className={styles.footer}>
        {navigation.previousUrl && <Link href={navigation.previousUrl}>← Previous</Link>}
        {solving && navigation.nextUrl && <Link href={navigation.nextUrl}>Skip →</Link>}
        <Link href={navigation.chapterUrl}>Return to chapter</Link>
        <span className={styles.footerTools}>
          <button type="button" onClick={onFlip} aria-label="Flip board">⇄ Flip</button>
          <button type="button" onClick={onToggleMuted} aria-pressed={muted} aria-label="Mute sounds">Sound {muted ? "off" : "on"}</button>
        </span>
      </div>
      {moveEntry}
    </div>
  </section>;
}
