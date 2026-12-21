import type { ReactNode } from "react";
import type { ChessColor } from "@/types/game";
import type { ReviewGame } from "@/types/saved-game";
import type { ReviewPhase } from "@/lib/analysis/phases";
import { REVIEW_MARKS, type ReviewMark } from "@/lib/analysis/marks";
import { MARKS, MoveMark } from "./move-mark";
import styles from "./game-review.module.css";

/**
 * The first screen of a review: the coach's sentence, the graph and both players side by side, above the way into the game.
 * Without actions it is a plain card, as docked beside the board on very wide screens.
 */
export function ReviewSummary({ game, marks, accuracy, phases, userColor, sentence, graph, children }: {
  game: ReviewGame; marks: (ReviewMark | null)[]; accuracy: Record<ChessColor, number | null> | null; phases: ReviewPhase[]; userColor: ChessColor;
  /** How the game went, in the coach's words. */
  sentence: string;
  graph?: ReactNode;
  /** The actions pinned below the summary. */
  children?: ReactNode;
}) {
  const { metadata } = game;
  // The player's own numbers come first, the opponent's beside them.
  const sides: ChessColor[] = userColor === "WHITE" ? ["WHITE", "BLACK"] : ["BLACK", "WHITE"];
  const name = (color: ChessColor) => `${color === "WHITE" ? metadata.whiteName ?? "White" : metadata.blackName ?? "Black"}${color === userColor ? " (you)" : ""}`;
  const count = (color: ChessColor, mark: ReviewMark) => game.moves.filter((move, index) => move.color === color && marks[index] === mark).length;
  const annotationCounts = (color: ChessColor) => {
    const counts = new Map<string, number>();
    for (const move of game.moves) if (move.color === color && move.pgnAnnotation) counts.set(move.pgnAnnotation, (counts.get(move.pgnAnnotation) ?? 0) + 1);
    return ["!!", "!", "!?", "?!", "?", "??"].filter(symbol => counts.has(symbol)).map(symbol => `${symbol} ×${counts.get(symbol)}`).join(" · ");
  };
  const rated = phases.filter(phase => phase.accuracy);
  return <section className={styles.screen} aria-label="Game summary">
    <div className={styles.screenBody}>
      <p className={`${styles.bubble} ${styles.lead}`}>{sentence}</p>
      {graph}
      {accuracy && <div className={styles.players}>{sides.map(color => accuracy[color] !== null && <div key={color} role="group" aria-label={`${color === "WHITE" ? "White" : "Black"} accuracy`}>
        <p><span className={`${styles.avatar} ${color === "BLACK" ? styles.blackAvatar : ""}`} aria-hidden="true">{color === "WHITE" ? "W" : "B"}</span><span>{name(color)}</span></p>
        <strong>{accuracy[color].toFixed(1)}%</strong>
        <small>Accuracy</small>
      </div>)}</div>}
      {marks.some(Boolean) && <table className={styles.counts}>
        <caption className="sr-only">Moves by mark</caption>
        {/* The accuracy cards above already name the two columns. */}
        <thead className={accuracy ? "sr-only" : undefined}><tr><th scope="col">{name(sides[0])}</th><th scope="col"><span className="sr-only">Mark</span></th><th scope="col">{name(sides[1])}</th></tr></thead>
        <tbody>{REVIEW_MARKS.map(mark => {
          const cell = (color: ChessColor) => { const total = count(color, mark); return <td style={{ color: MARKS[mark].color }} data-none={total === 0 ? "" : undefined}>{total}</td>; };
          return <tr key={mark}>{cell(sides[0])}<th scope="row"><span className={styles.markLabel}><MoveMark mark={mark} />{MARKS[mark].label}</span></th>{cell(sides[1])}</tr>;
        })}</tbody>
        {rated.length > 0 && <tbody>
          <tr><th colSpan={3} scope="rowgroup">Accuracy by phase</th></tr>
          {rated.map(({ phase, accuracy }) => {
            const cell = (color: ChessColor) => { const value = accuracy?.[color]; return <td>{value == null ? "—" : `${value.toFixed(1)}%`}</td>; };
            return <tr key={phase}>{cell(sides[0])}<th scope="row">{phase[0].toUpperCase() + phase.slice(1)}</th>{cell(sides[1])}</tr>;
          })}
        </tbody>}
      </table>}
      {game.moves.some(move => move.pgnAnnotation) && <p className="text-sm text-[var(--fg-2)]"><span className="font-semibold">PGN annotations: </span>{sides.map(color => `${name(color)}: ${annotationCounts(color) || "none"}`).join(" — ")}</p>}
    </div>
    {children && <div className={styles.screenFoot}>{children}</div>}
  </section>;
}
