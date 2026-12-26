import { requireOwnerId } from "@/lib/auth/owner";
import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { DEFAULT_PERSONA, personaSchema } from "./personas";
import { DEFAULT_PROVIDER, PROVIDERS, coachingSelectionSchema, providerSchema, resolveCoachingModel, type CoachingProvider, type CoachingSelection, type CoachingSettings } from "./providers";
import { listPersonalApiKeys } from "./api-keys";

export async function getCoachingProvider(db: PrismaClient, ownerId: string): Promise<CoachingProvider> {
  return (await getCoachingSelection(db, ownerId)).provider;
}
export async function getCoachingSelection(db: PrismaClient, ownerId: string): Promise<CoachingSelection> {
  const settings = await db.userSettings.findUnique({ where: { userId: requireOwnerId(ownerId) } });
  const provider = settings ? providerSchema.parse(settings.coachingProvider) : DEFAULT_PROVIDER;
  const persona = personaSchema.safeParse(settings?.coachingPersona);
  return { enabled: settings?.coachingEnabled ?? true, provider, model: resolveCoachingModel(provider, settings?.coachingModel), persona: persona.success ? persona.data : DEFAULT_PERSONA };
}
/**
 * Closes reviews that are only waiting for coaching: the engine results become the finished review.
 * One game, or all of the owner's when AI coaching is switched off. A coaching run still holding its lease is left to finish.
 */
export function finishReviewsWithoutCoaching(db: PrismaClient, ownerId: string, gameId?: string) {
  return db.game.updateMany({
    where: { ownerId: requireOwnerId(ownerId), ...(gameId === undefined ? {} : { id: gameId }), OR: [
      { analysisStatus: "ENGINE_COMPLETED" },
      { analysisStatus: "AI_RUNNING", analysisLeaseUntil: { lt: new Date() } },
      { analysisStatus: "AI_RUNNING", analysisLeaseUntil: null },
    ] },
    data: { analysisStatus: "COMPLETED", analysisError: null, analysisToken: null, analysisLeaseUntil: null },
  });
}
export async function saveCoachingProvider(db: PrismaClient, input: unknown, ownerId: string): Promise<CoachingProvider> {
  return (await saveCoachingSelection(db, { provider: input }, ownerId)).provider;
}
export async function saveCoachingSelection(db: PrismaClient, input: unknown, ownerId: string): Promise<CoachingSelection> {
  const selection = coachingSelectionSchema.parse(input);
  // Persona and the on/off switch are optional so provider-only saves keep the stored values.
  const data = { coachingProvider: selection.provider, coachingModel: selection.model, ...(selection.persona ? { coachingPersona: selection.persona } : {}),
    ...(selection.enabled === undefined ? {} : { coachingEnabled: selection.enabled }) };
  const save = db.userSettings.upsert({ where: { userId: requireOwnerId(ownerId) }, create: { userId: requireOwnerId(ownerId), ...data }, update: data });
  // Switching off also closes the reviews still waiting for coaching, so none is left asking for a retry.
  if (selection.enabled === false) await db.$transaction([save, finishReviewsWithoutCoaching(db, ownerId)]);
  else await save;
  return getCoachingSelection(db, ownerId);
}
export async function getCoachingSettings(db: PrismaClient, ownerId: string): Promise<CoachingSettings> {
  const [selection, personalKeys] = await Promise.all([getCoachingSelection(db, ownerId), listPersonalApiKeys(db, ownerId)]);
  // A user's own key overrides the server's; the server key is the shared fallback.
  const available = (provider: CoachingProvider) => Boolean(personalKeys?.[provider]?.readable || process.env[PROVIDERS[provider].key]?.trim());
  return { ...selection, available: { ANTHROPIC: available("ANTHROPIC"), OPENAI: available("OPENAI"), DEEPSEEK: available("DEEPSEEK") }, personalKeys };
}
