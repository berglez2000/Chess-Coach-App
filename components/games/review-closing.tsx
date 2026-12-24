import type { ReactNode } from "react";
import type { ChessColor } from "@/types/game";
import type { ReviewGame } from "@/types/saved-game";
import type { ReviewPhase } from "@/lib/analysis/phases";
import { isError, winChanceLoss, type ReviewMark } from "@/lib/analysis/marks";
import { UNKNOWN_OPENING } from "@/lib/openings/family";
import { MoveMark } from "./move-mark";
import styles from "./game-review.module.css";

const plurals = { blunder: "blunders", mistake: "mistakes", inaccuracy: "inaccuracies" } as const;
const list = new Intl.ListFormat("en-GB", { type: "conjunction" });

/**
 * The last screen of a review: one short card for each phase of the game, then what the coach wants remembered.
 * Without actions the cards stand on their own, as docked beside the board on very wide screens.
 */
export function ReviewClosing({ game, marks, phases, userColor, onSelectPly, children }: {
  game: ReviewGame; marks: (ReviewMark | null)[]; phases: ReviewPhase[]; userColor: ChessColor;
  onSelectPly: (ply: number) => void;
  /** The actions pinned below the cards. */
  children?: ReactNode;
}) {
  const { moves, coaching } = game;
  type Move = typeof moves[number];
  const label = (move: Move) => `${move.moveNumber}${move.color === "WHITE" ? "." : "…"} ${move.san}`;
  const loss = (move: Move) => (move.analysis && winChanceLoss(move.color, move.analysis)) ?? 0;
  // Where the game first left everything the player's other games had played.
  const fresh = moves.find(move => move.history);
  return <section className={styles.screen} aria-label="Review takeaways">
    <div className={styles.screenBody}>
      {children ? <div className={styles.bubble}>
        <h2 className={styles.bubbleTitle}>Review complete</h2>
        <p className={styles.bubbleText}>{marks.some(Boolean) ? "How each phase of the game went for you, and what to take from it." : "Analyze the game to see how each phase went."}</p>
      </div> : <h2 className={styles.bubbleTitle}>Phase by phase</h2>}
      {phases.map(({ phase, first, last, accuracy }) => {
        const own = moves.slice(first, last + 1).filter(move => move.color === userColor);
        const errors = own.filter(move => isError(marks[move.ply - 1]));
        const tally = (["blunder", "mistake", "inaccuracy"] as const).flatMap(mark => {
          const total = errors.filter(move => marks[move.ply - 1] === mark).length;
          return total ? [`${total} ${total === 1 ? mark : plurals[mark]}`] : [];
        });
        // The costliest slips, in the order they were played. Inaccuracies are named only when nothing worse happened.
        const serious = errors.filter(move => marks[move.ply - 1] !== "inaccuracy");
        const costliest = [...(serious.length ? serious : errors)].sort((a, b) => loss(b) - loss(a)).slice(0, 4);
        const lesson = costliest.find(move => move.coaching) ?? own.find(move => move.coaching);
        const title = phase[0].toUpperCase() + phase.slice(1);
        const from = moves[first].moveNumber, to = moves[last].moveNumber;
        return <article key={phase} className={styles.card} aria-label={title}>
          <header>
            <h3>{title}</h3>
            <span>{from === to ? `Move ${from}` : `Moves ${from}–${to}`}</span>
            {accuracy?.[userColor] != null && <strong title="Your accuracy in this phase">{accuracy[userColor].toFixed(1)}%</strong>}
          </header>
          {phase === "opening" && <p className={styles.cardNote}>{game.metadata.openingName ?? UNKNOWN_OPENING}</p>}
          {fresh && fresh.ply > first && fresh.ply <= last + 1 && <p>Your other games went the same way until <button type="button" className="font-semibold underline" onClick={() => onSelectPly(fresh.ply)}>{label(fresh)}</button>, a new move from {fresh.color === userColor ? "you" : "your opponent"}.</p>}
          {own.some(move => marks[move.ply - 1]) && <p>{errors.length ? `${list.format(tally)} from you.` : "No slips from you here."}</p>}
          {costliest.length > 0 && <div className={styles.chipRow}>{[...costliest].sort((a, b) => a.ply - b.ply).map(move =>
            <button key={move.ply} type="button" className={styles.moveChip} aria-label={`${label(move)} — ${marks[move.ply - 1]}`} onClick={() => onSelectPly(move.ply)}><MoveMark mark={marks[move.ply - 1]!} />{label(move)}</button>)}</div>}
          {lesson?.coaching && <p className={styles.lesson}><strong>Lesson from {label(lesson)}</strong>{lesson.coaching.lesson}</p>}
        </article>;
      })}
      {coaching?.strengths[0] && <article className={styles.card}><header><h3>A strength to keep</h3></header><p>{coaching.strengths[0]}</p></article>}
      {coaching?.improvements[0] && <article className={styles.card}><header><h3>Next time you play</h3></header><p>{coaching.improvements[0]}</p></article>}
    </div>
    {children && <div className={styles.screenFoot}>{children}</div>}
  </section>;
}
