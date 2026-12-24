import { requireApiUser } from "@/lib/auth/session";
import { listGames } from "@/lib/games/queries";
import { getDb } from "@/lib/db/client";
import { importGame } from "@/lib/games/import-game";
import { createImportRepository } from "@/lib/games/import-repository";
import type { ImportResponse } from "@/types/import";

export async function POST(request: Request) {
  const user = await requireApiUser(request);
  if (user instanceof Response) return user;
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: { code: "INVALID_REQUEST", message: "Send a valid JSON import request." } } satisfies ImportResponse, { status: 400 });
  }
  // Connect only after validation; configuration failures are sanitized by the service.
  const result = await importGame(input, {
    create: (game, color, recordingId) => createImportRepository(getDb(), user.id).create(game, color, recordingId),
    findDuplicate: game => createImportRepository(getDb(), user.id).findDuplicate(game),
  });
  const failure = "error" in result ? result.error.code : null;
  return Response.json(result, { status: failure === "IMPORT_FAILED" ? 500 : failure === "DUPLICATE_GAME" ? 409 : failure ? 400 : 201 });
}

export async function GET() {
  const user = await requireApiUser();
  if (user instanceof Response) return user;
  try {
    return Response.json({ games: await listGames(getDb(), user.id) });
  } catch {
    return Response.json({ error: { code: "READ_FAILED", message: "Could not load your games. Please try again." } }, { status: 500 });
  }
}
