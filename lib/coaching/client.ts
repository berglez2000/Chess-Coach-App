import { requireOwnerId } from "@/lib/auth/owner";
import "server-only";
import { getDb } from "@/lib/db/client";
import { createCoachingClient } from "@/lib/coaching/ai-client";
import { createCoachingRepository } from "@/lib/coaching/repository";
import { coachGame } from "@/lib/coaching/orchestrate";

import { finishReviewsWithoutCoaching, getCoachingSelection } from "./settings";
import { getPersonalApiKey } from "./api-keys";

export async function coachSavedGame(id: string, ownerId: string, expectedRevision?: number) {
  const db = getDb();
  const { enabled, provider, model, persona } = await getCoachingSelection(db, requireOwnerId(ownerId));
  if (!enabled) {
    // Off in Settings: a first review ends on the engine results, and a regeneration is refused.
    if (expectedRevision === undefined) await finishReviewsWithoutCoaching(db, ownerId, id);
    return { status: "DISABLED" as const };
  }
  const options = { provider, model, expectedRevision };
  const personalKey = await getPersonalApiKey(db, ownerId, provider);
  return coachGame(id, createCoachingRepository(db, options, ownerId), createCoachingClient(provider, model, personalKey), provider, persona);
}
