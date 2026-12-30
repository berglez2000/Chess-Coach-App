import { pgnGameDetails, pgnReviewMetadata } from "@/lib/pgn/review-metadata";
import { requireOwnerId } from "@/lib/auth/owner";
import { positiveHighlightPlies } from "@/lib/coaching/review-highlights";
import { toReviewAnalysis } from "@/lib/analysis/review";
import type { PrismaClient } from "@/generated/prisma/client";
import type { GameSummary, SavedGame, ReviewCoachingAnnotation, GameCoachingSummary } from "@/types/saved-game";
import type { GameResult } from "@/types/game";
import { COACHING_CATEGORIES, COACHING_CLASSIFICATIONS } from "@/lib/coaching/contract";
import { openingNamesByPly } from "@/lib/openings/classify";
import { summarizeOpeningFamilies, type OpeningFamilySummary } from "@/lib/openings/overview";
import { POSITION_HISTORY_PLIES, positionHistory, positionPrefixes } from "./position-history";

const summarySelect = {
  id: true, whiteName: true, blackName: true, result: true, playedAt: true,
  openingName: true, eco: true, openingFamily: true, userColor: true, analysisStatus: true, createdAt: true,
} as const;

/** The owner's games, newest first. `family` keeps one opening family; null keeps the games without an opening name. */
export async function listGames(db: PrismaClient, ownerId: string, { limit, family }: { limit?: number; family?: string | null } = {}): Promise<GameSummary[]> {
  const games = await db.game.findMany({ where: { ownerId: requireOwnerId(ownerId), ...(family === undefined ? {} : { openingFamily: family }) }, ...(limit === undefined ? {} : { take: limit }), select: summarySelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  return games.map(({ analysisStatus, playedAt, createdAt, ...game }) => ({
    ...game, status: analysisStatus, playedAt: playedAt?.toISOString() ?? null, createdAt: createdAt.toISOString(),
  }));
}

/** The owner's results in every opening family. One light row per game, counted here: fine for thousands of games. */
export async function openingOverview(db: PrismaClient, ownerId: string): Promise<OpeningFamilySummary[]> {
  return summarizeOpeningFamilies(await db.game.findMany({ where: { ownerId: requireOwnerId(ownerId) }, select: { openingFamily: true, userColor: true, result: true } }));
}

/** Count all saved games while fetching only the five newest summaries. */
export async function getDashboard(db: PrismaClient, ownerId: string): Promise<{ count: number; recentGames: GameSummary[] }> {
  const [count, recentGames] = await Promise.all([db.game.count({ where: { ownerId: requireOwnerId(ownerId) } }), listGames(db, ownerId, { limit: 5 })]);
  return { count, recentGames };
}

export async function findGame(db: PrismaClient, id: string, ownerId: string): Promise<SavedGame | null> {
  const stored = await db.game.findUnique({ where: { id, ownerId: requireOwnerId(ownerId) }, select: {
    ...summarySelect, analysisError: true, analysisLeaseUntil: true, initialFen: true, event: true, site: true, round: true,
    timeControl: true, termination: true, pgn: true, note: true,
    coachingProvider: true, coachingRevision: true, coachingSummary: true, coachingStrengths: true, coachingImprovements: true, coachingModel: true,
    moves: { orderBy: { ply: "asc" }, select: {
      engineAnalysis: { select: { assessment: true, bestMoveSan: true, pvSan: true, runId: true, analyzedAt: true, configuration: true } },
      coachingAnnotation: { select: { classification: true, headline: true, explanation: true, lesson: true, category: true, model: true, provider: true } },
      ply: true, moveNumber: true, color: true, san: true, uci: true, fenBefore: true, fenAfter: true, note: true,
    } },
  } });
  if (!stored) return null;
  const { whiteName, blackName, result, openingName, openingFamily, event, site, round, eco, timeControl, termination } = stored;
  const display = pgnReviewMetadata(stored.pgn ?? "");
  const playedAt = stored.playedAt?.toISOString() ?? null;

  const coaching: GameCoachingSummary | null =
    stored.coachingSummary && stored.coachingModel
      ? { summary: stored.coachingSummary, strengths: stored.coachingStrengths, improvements: stored.coachingImprovements, model: stored.coachingModel, provider: stored.coachingProvider ?? "ANTHROPIC" }
      : null;

  const positivePlies = positiveHighlightPlies(stored.userColor, stored.moves);
  // Named here so the opening book stays on the server; the review shows the name of the position it is on.
  const openingNames = openingNamesByPly(stored.initialFen, stored.moves.map(move => move.fenAfter));
  // The moves the owner's other games, played with the same colour, made from this game's early positions.
  // Only moves from those very positions are read, so the cost follows the games that share them, not the library.
  const prefixes = positionPrefixes(stored.moves);
  const history = positionHistory(stored.moves, prefixes.length === 0 ? [] : await db.gameMove.findMany({
    where: { ply: { lte: POSITION_HISTORY_PLIES }, game: { ownerId: requireOwnerId(ownerId), userColor: stored.userColor, id: { not: stored.id } }, OR: prefixes.map(prefix => ({ fenBefore: { startsWith: prefix } })) },
    select: { gameId: true, ply: true, san: true, fenBefore: true, game: { select: { result: true, playedAt: true, createdAt: true } } },
  }), stored.userColor);

  return {
    coachingRevision: stored.coachingRevision,
    id: stored.id, whiteName, blackName, result, playedAt, openingName, eco, openingFamily, userColor: stored.userColor,
    status: stored.analysisStatus, createdAt: stored.createdAt.toISOString(),
    analysisError: stored.analysisError, analysisLeaseUntil: stored.analysisLeaseUntil?.toISOString() ?? null,
    game: {
      initialFen: stored.initialFen,
      coaching,
      ...(stored.note ? { note: stored.note } : {}),
      details: pgnGameDetails(display.headers),
      moves: stored.moves.map(({ engineAnalysis, coachingAnnotation, note, ...move }, index) => ({
        ...move,
        ...(note ? { note } : {}),
        ...(display.clocks[move.ply] !== undefined ? { clockSeconds: display.clocks[move.ply] } : {}),
        ...(display.annotations[move.ply] ? { pgnAnnotation: display.annotations[move.ply] } : {}),
        ...(display.comments[move.ply] ? { pgnComment: display.comments[move.ply] } : {}),
        ...(positivePlies.has(move.ply) ? { positiveHighlight: true } : {}),
        ...(openingNames[index] ? { openingName: openingNames[index].name } : {}),
        ...(history.has(move.ply) ? { history: history.get(move.ply) } : {}),
        analysis: toReviewAnalysis(engineAnalysis),
        coaching: toReviewCoachingAnnotation(coachingAnnotation),
      })),
      metadata: { ...(display.whiteRating ? { whiteRating: display.whiteRating } : {}), ...(display.blackRating ? { blackRating: display.blackRating } : {}), whiteName, blackName, result: result as GameResult, playedAt, openingName, event, site, round, eco, openingFamily, timeControl, termination },
    },
  };
}

function toReviewCoachingAnnotation(
  row: { classification: string; headline: string | null; explanation: string; lesson: string; category: string; model: string; provider: import("@/lib/coaching/providers").CoachingProvider } | null,
): ReviewCoachingAnnotation | null {
  if (!row) return null;
  if (!(COACHING_CLASSIFICATIONS as readonly string[]).includes(row.classification)) return null;
  if (!(COACHING_CATEGORIES as readonly string[]).includes(row.category)) return null;
  return {
    classification: row.classification as ReviewCoachingAnnotation["classification"],
    headline: row.headline,
    explanation: row.explanation,
    lesson: row.lesson,
    category: row.category as ReviewCoachingAnnotation["category"],
    model: row.model,
    provider: row.provider,
  };
}
