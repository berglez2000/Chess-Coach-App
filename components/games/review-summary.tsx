import type { ChessColor } from "@/types/game";
import type { ReviewGame } from "@/types/saved-game";
import { REVIEW_MARKS, type ReviewMark } from "@/lib/analysis/marks";
import { MARKS, MoveMark } from "./move-mark";
import styles from "./game-review.module.css";

const sides = ["WHITE", "BLACK"] as const;

/** Both players side by side: accuracy and how many moves earned each mark. */
export function ReviewSummary({ game, marks, accuracy, userColor }: {
  game: ReviewGame; marks: (ReviewMark | null)[]; accuracy: Record<ChessColor, number | null> | null; userColor: ChessColor;
}) {
  const { metadata } = game;
  const name = (color: ChessColor) => color === "WHITE" ? metadata.whiteName ?? "White" : metadata.blackName ?? "Black";
  const count = (color: ChessColor, mark: ReviewMark) => game.moves.filter((move, index) => move.color === color && marks[index] === mark).length;
  const annotationCounts = (color: ChessColor) => {
    const counts = new Map<string, number>();
    for (const move of game.moves) if (move.color === color && move.pgnAnnotation) counts.set(move.pgnAnnotation, (counts.get(move.pgnAnnotation) ?? 0) + 1);
    return ["!!", "!", "!?", "?!", "?", "??"].filter(symbol => counts.has(symbol)).map(symbol => `${symbol} ×${counts.get(symbol)}`).join(" · ");
  };
  return <section className={styles.summary} aria-label="Game summary">
    <h3 className={styles.summaryHeading}>Game summary</h3>
    {accuracy && <div className={styles.accuracy}>{sides.map(color => accuracy[color] !== null && <div key={color} role="group" aria-label={`${color === "WHITE" ? "White" : "Black"} accuracy`}>
      <span className={`${styles.avatar} ${color === "BLACK" ? styles.blackAvatar : ""}`} aria-hidden="true">{color === "WHITE" ? "W" : "B"}</span>
      <span>{name(color)}{color === userColor ? " (you)" : ""}<small>Accuracy</small></span>
      <strong>{accuracy[color].toFixed(1)}%</strong>
    </div>)}</div>}
    {marks.some(Boolean) && <table className={styles.counts}>
      <caption className="sr-only">Moves by mark</caption>
      <thead><tr><th scope="col"><span className="sr-only">Mark</span></th>{sides.map(color => <th key={color} scope="col">{name(color)}{color === userColor ? " (you)" : ""}</th>)}</tr></thead>
      <tbody>{REVIEW_MARKS.map(mark => <tr key={mark}>
        <th scope="row"><MoveMark mark={mark} />{MARKS[mark].label}</th>
        {sides.map(color => <td key={color} style={{ color: MARKS[mark].color }}>{count(color, mark)}</td>)}
      </tr>)}</tbody>
    </table>}
    {game.moves.some(move => move.pgnAnnotation) && <p className="mt-3 text-sm text-[var(--fg-2)]"><span className="font-semibold">PGN annotations: </span>{sides.map(color => `${name(color)}: ${annotationCounts(color) || "none"}`).join(" — ")}</p>}
  </section>;
}
