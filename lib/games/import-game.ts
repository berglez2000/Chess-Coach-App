import { parsePgn } from "@/lib/pgn/parse";
import { PgnParseError } from "@/lib/pgn/error";
import { importGameSchema } from "@/lib/validation/import-game";
import type { ChessColor, ParsedGame } from "@/types/game";
import type { ImportResponse } from "@/types/import";

export interface ImportRepository {
  create(game: ParsedGame, userColor: ChessColor, recordingId?: string): Promise<{ id: string }>;
  /** A game the owner already saved with exactly these moves, if any. */
  findDuplicate(game: ParsedGame): Promise<{ id: string } | null>;
}

export async function importGame(input: unknown, repository: ImportRepository): Promise<ImportResponse> {
  const validated = importGameSchema.safeParse(input);
  if (!validated.success) {
    const fields: { userColor?: string; pgn?: string } = {};
    for (const issue of validated.error.issues) {
      const field = issue.path[0];
      if (field === "userColor" || field === "pgn") fields[field] ??= issue.message;
    }
    return { error: { code: "INVALID_INPUT", message: "Check the highlighted fields.", fields } };
  }
  try {
    const game = parsePgn(validated.data.pgn);
    // Recordings carry their own retry protection; only pasted PGNs are checked against the library.
    const duplicate = validated.data.recordingId ? null : await repository.findDuplicate(game);
    if (duplicate) return { error: { code: "DUPLICATE_GAME", message: "This game is already in your library.", gameId: duplicate.id } };
    const { id } = validated.data.recordingId
      ? await repository.create(game, validated.data.userColor, validated.data.recordingId)
      : await repository.create(game, validated.data.userColor);
    return { gameId: id, status: "PENDING", userColor: validated.data.userColor, game };
  } catch (error) {
    if (error instanceof PgnParseError) {
      return { error: { code: error.code, message: "The PGN could not be imported.", fields: { pgn: error.message } } };
    }
    return { error: { code: "IMPORT_FAILED", message: "Could not save your game. Your input is still here; check that local PostgreSQL is running, then please try again." } };
  }
}
