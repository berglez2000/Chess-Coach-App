import { requireUser } from "@/lib/auth/session";
import { GameSummaryList } from "@/components/games/game-summary-list";
import { OpeningRecordView, scoreLabel } from "@/components/games/opening-record";
import Link from "next/link";
import { getDb } from "@/lib/db/client";
import { listGames } from "@/lib/games/queries";
import { UNKNOWN_OPENING } from "@/lib/openings/family";
import { summarizeOpeningFamilies } from "@/lib/openings/overview";
import { Icon } from "@/components/ui/icon";
import shared from "@/components/ui/simple-page.module.css";
import styles from "@/components/games/game-library.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your games | Chess Coach" };

export default async function GamesPage({ searchParams }: { searchParams?: Promise<{ family?: string | string[] }> }) {
  const user = await requireUser();
  const query = await searchParams;
  // ?family=… keeps the games of one opening family; the unknown label stands for games without an opening name.
  const family = (Array.isArray(query?.family) ? query.family[0] : query?.family)?.trim() || undefined;
  const games = await listGames(getDb(), user.id, family === undefined ? {} : { family: family === UNKNOWN_OPENING ? null : family });
  const completed = games.filter(game => game.status === "COMPLETED").length;
  const inProgress = games.filter(game => ["ENGINE_RUNNING", "AI_RUNNING"].includes(game.status)).length;
  const results = family === undefined ? undefined : summarizeOpeningFamilies(games)[0];
  return <main id="main-content" className={shared.page}>
    <header className={styles.header}>
      <div>

        <h1 className={shared.heading}>Your games</h1>
        <p className={shared.description}>Every game has a lesson. Revisit your moves and find your next improvement.</p>
      </div>
      <div className="flex flex-wrap gap-3"><Link href="/games/record" className={shared.primary}>Record board game</Link><Link href="/games/new" className={shared.primary}><Icon name="import" />Import a game</Link></div>
    </header>
    {family !== undefined ? (results ? <>
      <dl className={styles.stats} aria-label={`Your results in ${family}`}>
        <div className={styles.stat}><dt>As White</dt><dd><OpeningRecordView record={results.white} /></dd></div>
        <div className={styles.stat}><dt>As Black</dt><dd><OpeningRecordView record={results.black} /></dd></div>
        <div className={styles.stat}><dt>Score</dt><dd>{scoreLabel(results.score)}</dd></div>
      </dl>
      <section aria-labelledby="library-title">
        <div className={styles.sectionHeader}><h2 id="library-title">{family} — {games.length} {games.length === 1 ? "game" : "games"}</h2><p><Link href="/games">Clear filter</Link><Link href="/games/openings">Results by opening <span aria-hidden="true">→</span></Link></p></div>
        <GameSummaryList games={games} />
      </section>
    </> : <section className={styles.empty} aria-labelledby="empty-title">
      <span className={styles.emptyIcon}><Icon name="games" size={28} /></span>
      <h2 id="empty-title">No games in {family}</h2>
      <p>None of your saved games was played in this opening.</p>
      <Link href="/games" className={shared.link}>Show all your games <span aria-hidden="true">→</span></Link>
    </section>) : games.length === 0 ? <section className={styles.empty} aria-labelledby="empty-title">
      <span className={styles.emptyIcon}><Icon name="games" size={28} /></span>
      <h2 id="empty-title">No saved games yet</h2>
      <p>Import your first game to start reviewing. Bring a PGN from your favorite chess platform and learn from the moves you played.</p>
      <Link href="/games/new" className={shared.link}>Import your first game <span aria-hidden="true">→</span></Link>
    </section> : <>
      <dl className={styles.stats} aria-label="Game library summary">
        {[{ label: "Saved games", value: games.length, icon: "games" }, { label: "Analysis complete", value: completed, icon: "check" }, { label: "Analysis in progress", value: inProgress, icon: "learning" }].map(stat => <div key={stat.label} className={styles.stat}>
          <dt><Icon name={stat.icon as "games" | "check" | "learning"} />{stat.label}</dt><dd>{stat.value}</dd>
        </div>)}
      </dl>
      <section aria-labelledby="library-title">
        <div className={styles.sectionHeader}><h2 id="library-title">Game library <span className={styles.count}>{games.length}</span></h2><p><Link href="/games/openings">Results by opening <span aria-hidden="true">→</span></Link>Newest imports first</p></div>
        <GameSummaryList games={games} />
      </section>
    </>}
  </main>;
}
