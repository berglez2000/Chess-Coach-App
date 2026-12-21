import type { ChessColor } from "@/types/game";

/** Finished games from the owner's side of the board. */
export interface OpeningRecord { wins: number; draws: number; losses: number }

export interface OpeningFamilySummary {
  /** Null gathers the games without an opening name. */
  family: string | null;
  /** Every game in the family, unfinished ones included. */
  games: number;
  white: OpeningRecord;
  black: OpeningRecord;
  /** Points won out of those played, 0–100: a win is 1, a draw ½. Unfinished games are left out; null when none is finished. */
  score: number | null;
}

export interface OpeningResultRow { openingFamily: string | null; userColor: ChessColor; result: string }

/** The owner's results in each opening family, the most played first. Games without an opening name come last. */
export function summarizeOpeningFamilies(rows: OpeningResultRow[]): OpeningFamilySummary[] {
  const families = new Map<string | null, Omit<OpeningFamilySummary, "score">>();
  for (const { openingFamily, userColor, result } of rows) {
    let summary = families.get(openingFamily);
    if (!summary) families.set(openingFamily, summary = { family: openingFamily, games: 0, white: { wins: 0, draws: 0, losses: 0 }, black: { wins: 0, draws: 0, losses: 0 } });
    summary.games++;
    const record = userColor === "WHITE" ? summary.white : summary.black;
    if (result === "1/2-1/2") record.draws++;
    else if (result === "1-0" || result === "0-1") record[result === (userColor === "WHITE" ? "1-0" : "0-1") ? "wins" : "losses"]++;
  }
  return [...families.values()].map(summary => {
    const { wins, draws, losses } = totalRecord(summary);
    const finished = wins + draws + losses;
    return { ...summary, score: finished ? (wins + draws / 2) / finished * 100 : null };
  }).sort((a, b) => Number(a.family === null) - Number(b.family === null) || b.games - a.games || (a.family ?? "").localeCompare(b.family ?? ""));
}

/** Both colours together. */
export function totalRecord({ white, black }: Pick<OpeningFamilySummary, "white" | "black">): OpeningRecord {
  return { wins: white.wins + black.wins, draws: white.draws + black.draws, losses: white.losses + black.losses };
}
