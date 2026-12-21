import { loadEnvConfig } from "@next/env";

// Renames the opening of every saved game with our own classifier: npm run openings:backfill
// Header names saved by older imports are overwritten. Running it again changes nothing, unless the opening book changed.
const BATCH = 200;
/** The classifier reads no further than this, so later moves are not loaded. */
const PLIES = 40;

async function main() {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
  const { getDb } = await import("../lib/db/client");
  const { classifyOpening } = await import("../lib/openings/classify");
  const db = getDb();
  let changed = 0, unchanged = 0, unclassified = 0;
  try {
    for (let cursor: string | undefined; ;) {
      const games = await db.game.findMany({
        take: BATCH, ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}), orderBy: { id: "asc" },
        select: { id: true, initialFen: true, openingName: true, eco: true, openingFamily: true,
          moves: { where: { ply: { lte: PLIES } }, orderBy: { ply: "asc" }, select: { fenAfter: true } } },
      });
      if (games.length === 0) break;
      cursor = games[games.length - 1].id;
      for (const game of games) {
        const opening = classifyOpening(game.initialFen, game.moves.map(move => move.fenAfter));
        const next = { openingName: opening?.name ?? null, eco: opening?.eco ?? null, openingFamily: opening?.family ?? null };
        if (!opening) unclassified++;
        if (next.openingName === game.openingName && next.eco === game.eco && next.openingFamily === game.openingFamily) { unchanged++; continue; }
        // A raw statement, so renaming the opening does not count as an edit of the game (updatedAt stays).
        await db.$executeRaw`UPDATE "Game" SET "openingName" = ${next.openingName}, "eco" = ${next.eco}, "openingFamily" = ${next.openingFamily} WHERE "id" = ${game.id}`;
        changed++;
      }
    }
    console.log(`Openings: ${changed + unchanged} games checked, ${changed} changed, ${unchanged} already up to date, ${unclassified} without an opening name.`);
  } finally {
    await db.$disconnect();
  }
}

main().catch(error => {
  console.error("Opening backfill failed. Check that PostgreSQL is running and the migrations are applied.");
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
