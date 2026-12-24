import type { CoachingProvider } from "@/lib/coaching/providers";
import type { ReviewAnalysis } from "@/lib/analysis/review";
import type { CoachingCategory, CoachingClassification } from "@/lib/coaching/contract";
import type { ChessColor, ParsedGame, ParsedGameMove } from "./game";
import type { PgnGameDetails } from "@/lib/pgn/review-metadata";
import type { PositionHistory } from "@/lib/games/position-history";

export type AnalysisStatus = "PENDING" | "ENGINE_RUNNING" | "ENGINE_COMPLETED" | "AI_RUNNING" | "COMPLETED" | "FAILED";

export interface ReviewCoachingAnnotation {
  classification: CoachingClassification;
  headline: string | null;
  explanation: string;
  lesson: string;
  category: CoachingCategory;
  model: string;
  provider: CoachingProvider;
}

export interface GameCoachingSummary {
  summary: string;
  strengths: string[];
  improvements: string[];
  model: string;
  provider: CoachingProvider;
}

export type ReviewGame = Pick<ParsedGame, "initialFen" | "metadata"> & {
  moves: (ParsedGameMove & {
    positiveHighlight?: boolean; analysis?: ReviewAnalysis | null; coaching?: ReviewCoachingAnnotation | null;
    /** Move-assessment symbol (!, ?, ?!, …) supplied in the PGN. */
    pgnAnnotation?: string;
    /** Free-text comment supplied in the PGN, with clock commands removed. */
    pgnComment?: string;
    /** The owner's own note on this move. */
    note?: string;
    /** Our name for the position after this move, on the half-moves where the opening book has one. */
    openingName?: string;
    /** What the owner's other games played from the position before this move, where the move itself is new to them. */
    history?: PositionHistory;
  })[];
  coaching?: GameCoachingSummary | null;
  /** The owner's own note on the whole game. */
  note?: string;
  details?: PgnGameDetails;
};

export interface GameSummary {
  id: string;
  whiteName: string | null;
  blackName: string | null;
  result: string;
  playedAt: string | null;
  openingName: string | null;
  eco: string | null;
  openingFamily: string | null;
  userColor: ChessColor;
  status: AnalysisStatus;
  createdAt: string;
}
export interface SavedGame extends GameSummary {
  coachingRevision: number;
  analysisError: string | null;
  analysisLeaseUntil: string | null;
  game: ReviewGame;
}
