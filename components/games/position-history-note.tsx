import Link from "next/link";
import type { ChessColor } from "@/types/game";
import type { PositionHistory } from "@/lib/games/position-history";
import { OpeningRecordView } from "./opening-record";
import styles from "./game-review.module.css";

/** No more moves than this are listed; the rest are only counted. */
const SHOWN = 3;
const games = (count: number) => `${count} ${count === 1 ? "game" : "games"}`;

/**
 * Under the coach's line on a move that is new to the player: how often their other games had the position before it,
 * what was played from it there and how those games ended. Each move leads to the latest game it was played in.
 * `own` tells the player's own move from their opponent's.
 */
export function PositionHistoryNote({ history, move, own }: { history: PositionHistory; move: { moveNumber: number; color: ChessColor; san: string }; own: boolean }) {
  const label = (san: string) => `${move.moveNumber}${move.color === "WHITE" ? "." : "…"} ${san}`;
  const more = history.moves.length - SHOWN;
  return <div className={styles.history}>
    <p><strong>{own ? "New for you" : "New from your opponent"}</strong>
      {own ? `You have had this position in ${history.games} other ${history.games === 1 ? "game" : "games"} and played:` : `You have faced this position in ${history.games} other ${history.games === 1 ? "game, where your opponent" : "games, where your opponents"} played:`}</p>
    <ul>{history.moves.slice(0, SHOWN).map(choice => <li key={choice.san}>
      <Link href={`/games/${choice.gameId}?ply=${choice.ply}`} title="Open the latest game with this move">{label(choice.san)}</Link>
      <span>{games(choice.games)}</span>
      <span><OpeningRecordView record={choice.record} /></span>
    </li>)}</ul>
    {more > 0 && <small>and {more} other {more === 1 ? "move" : "moves"}</small>}
  </div>;
}
