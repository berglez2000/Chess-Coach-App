import { requireUser } from "@/lib/auth/session";
import { OpeningRecordView, scoreLabel } from "@/components/games/opening-record";
import Link from "next/link";
import { getDb } from "@/lib/db/client";
import { openingOverview } from "@/lib/games/queries";
import { UNKNOWN_OPENING, openingFamilyHref } from "@/lib/openings/family";
import { Icon } from "@/components/ui/icon";
import shared from "@/components/ui/simple-page.module.css";
import styles from "@/components/games/game-library.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Results by opening | Chess Coach" };

export default async function OpeningResultsPage() {
  const user = await requireUser();
  const families = await openingOverview(getDb(), user.id);
  return <main id="main-content" className={shared.page}>
    <nav aria-label="Breadcrumb" className={shared.breadcrumb}><Link href="/games">Your games</Link><span aria-hidden="true">/</span><span>Results by opening</span></nav>
    <header className={styles.header}>
      <div>
        <h1 className={shared.heading}>Results by opening</h1>
        <p className={shared.description}>Your games grouped by opening, with how you scored as White and as Black. Choose an opening to see its games.</p>
      </div>
    </header>
    {families.length === 0 ? <section className={styles.empty} aria-labelledby="empty-title">
      <span className={styles.emptyIcon}><Icon name="games" size={28} /></span>
      <h2 id="empty-title">No saved games yet</h2>
      <p>Import a game and its opening is named and counted here.</p>
      <Link href="/games/new" className={shared.link}>Import your first game <span aria-hidden="true">→</span></Link>
    </section> : <table className={styles.openings}>
      <caption className="sr-only">Your results in each opening, the most played first</caption>
      <thead><tr>
        <th scope="col" className={styles.name}>Opening</th>
        <th scope="col" className={styles.number}>Games</th>
        <th scope="col">As White <small>Wins, draws, losses</small></th>
        <th scope="col">As Black <small>Wins, draws, losses</small></th>
        <th scope="col" className={styles.number}>Score</th>
      </tr></thead>
      <tbody>{families.map(({ family, games, white, black, score }) => <tr key={family ?? ""}>
        <th scope="row"><Link href={openingFamilyHref(family)}>{family ?? UNKNOWN_OPENING}</Link></th>
        <td className={styles.number}>{games}</td>
        <td><OpeningRecordView record={white} bar /></td>
        <td><OpeningRecordView record={black} bar /></td>
        <td className={styles.number}>{scoreLabel(score)}</td>
      </tr>)}</tbody>
    </table>}
  </main>;
}
