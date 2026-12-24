import type { ChessColor } from "@/types/game";
import { positionKey } from "@/lib/openings/epd";
import type { OpeningRecord } from "@/lib/openings/overview";

/** Positions are compared over the first 40 half-moves only: later ones practically never come back in another game. */
export const POSITION_HISTORY_PLIES = 40;

/** One move the owner's other games saw from a position. */
export interface PositionHistoryMove {
  san: string;
  /** The other games in which it was played from the position. */
  games: number;
  /** The owner's results in those games. Unfinished games are left out. */
  record: OpeningRecord;
  /** The latest of those games and the half-move in it, to link to. */
  gameId: string;
  ply: number;
}

/** What the owner's other games did in the position before a move. A move has one only where it is itself new to them. */
export interface PositionHistory {
  /** The other games that had the position on the board, with the owner on the same side. */
  games: number;
  /** The moves played from it there, the most played first. */
  moves: PositionHistoryMove[];
}

/** A move of another game of the owner's, played with the same colour as the reviewed game. */
export interface PositionHistoryRow {
  gameId: string;
  ply: number;
  san: string;
  fenBefore: string;
  game: { result: string; playedAt: Date | null; createdAt: Date };
}

type Move = { ply: number; san: string; fenBefore: string };
const early = (moves: readonly Move[]) => moves.filter(move => move.ply <= POSITION_HISTORY_PLIES);
const when = ({ game }: PositionHistoryRow) => (game.playedAt ?? game.createdAt).getTime();

/**
 * What a saved FEN starts with when it shows one of the game's early positions: the position without its
 * move counters, so a game that reached it by another move order is found too.
 */
export function positionPrefixes(moves: readonly Move[]): string[] {
  return [...new Set(early(moves).map(move => `${positionKey(move.fenBefore)} `))];
}

/**
 * For each half-move that is new to the owner, what their other games played from the same position.
 * A move already played from the position somewhere else gets nothing: the game is still on known ground.
 */
export function positionHistory(moves: readonly Move[], rows: readonly PositionHistoryRow[], userColor: ChessColor): Map<number, PositionHistory> {
  // A game that repeats a position counts once, with the move it played first.
  const seen = new Map<string, Map<string, PositionHistoryRow>>();
  for (const row of rows) {
    const key = positionKey(row.fenBefore);
    let games = seen.get(key);
    if (!games) seen.set(key, games = new Map());
    const first = games.get(row.gameId);
    if (!first || row.ply < first.ply) games.set(row.gameId, row);
  }
  const won = userColor === "WHITE" ? "1-0" : "0-1";
  const history = new Map<number, PositionHistory>();
  for (const move of early(moves)) {
    const games = seen.get(positionKey(move.fenBefore));
    if (!games) continue;
    const bySan = new Map<string, PositionHistoryRow[]>();
    for (const row of games.values()) bySan.set(row.san, [...(bySan.get(row.san) ?? []), row]);
    if (bySan.has(move.san)) continue;
    const choices = [...bySan].map(([san, same]) => {
      const latest = same.reduce((a, b) => when(b) > when(a) ? b : a);
      const record = { wins: 0, draws: 0, losses: 0 };
      for (const { game: { result } } of same) {
        if (result === "1/2-1/2") record.draws++;
        else if (result === "1-0" || result === "0-1") record[result === won ? "wins" : "losses"]++;
      }
      return { at: when(latest), choice: { san, games: same.length, record, gameId: latest.gameId, ply: latest.ply } };
    }).sort((a, b) => b.choice.games - a.choice.games || b.at - a.at || a.choice.san.localeCompare(b.choice.san));
    history.set(move.ply, { games: games.size, moves: choices.map(({ choice }) => choice) });
  }
  return history;
}
