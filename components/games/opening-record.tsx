import type { OpeningRecord } from "@/lib/openings/overview";
import styles from "./game-library.module.css";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Wins, draws and losses the way chess tables write them: +5 =2 −1. `bar` adds their shares as a strip underneath. */
export function OpeningRecordView({ record: { wins, draws, losses }, bar = false }: { record: OpeningRecord; bar?: boolean }) {
  if (wins + draws + losses === 0) return <span className={styles.none}><span aria-hidden="true">—</span><span className="sr-only">No finished games</span></span>;
  return <>
    <span className={styles.record} aria-hidden="true">
      <span className={styles.win}>+{wins}</span><span className={styles.draw}>={draws}</span><span className={styles.lost}>−{losses}</span>
    </span>
    <span className="sr-only">{plural(wins, "win", "wins")}, {plural(draws, "draw", "draws")}, {plural(losses, "loss", "losses")}</span>
    {bar && <span className={styles.bar} aria-hidden="true">
      <i className={styles.win} style={{ flexGrow: wins }} /><i className={styles.draw} style={{ flexGrow: draws }} /><i className={styles.lost} style={{ flexGrow: losses }} />
    </span>}
  </>;
}

/** Points won out of those played, as a whole percentage. */
export function scoreLabel(score: number | null): string {
  return score === null ? "—" : `${Math.round(score)}%`;
}
