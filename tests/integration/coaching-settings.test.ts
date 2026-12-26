import { createTestOwner } from "../support/test-owner";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { getCoachingProvider, saveCoachingProvider, getCoachingSelection, saveCoachingSelection } from "@/lib/coaching/settings";
import { COACHING_MODELS, type CoachingProvider } from "@/lib/coaching/providers";
import { createImportRepository } from "@/lib/games/import-repository";
import { parsePgn } from "@/lib/pgn/parse";
import { assertTestDatabase, createTestDb } from "../support/database";
const db = createTestDb();
let ownerId: string;
const others: string[] = [];
beforeAll(async () => {
  await assertTestDatabase(db);
  ownerId = await createTestOwner(db);
});
it("persists every model across database clients", async () => {
  for (const provider of Object.keys(COACHING_MODELS) as CoachingProvider[]) {
    for (const { id: model } of COACHING_MODELS[provider]) {
      await saveCoachingSelection(db, { provider, model }, ownerId);
      const reopened = createTestDb();
      try { expect(await getCoachingSelection(reopened, ownerId)).toEqual({ enabled: true, provider, model, persona: "BALANCED" }); }
      finally { await reopened.$disconnect(); }
    }
  }
});
afterAll(async () => {
  await assertTestDatabase(db);
  await db.game.deleteMany({ where: { ownerId: { in: [ownerId, ...others] } } });
  await db.user.deleteMany({ where: { id: { in: [ownerId, ...others] } } });
  await db.$disconnect();
});
it("persists both choices across new database clients and rejects unsupported values", async () => {
  for (const provider of ["OPENAI", "ANTHROPIC"] as const) {
    await saveCoachingProvider(db, provider, ownerId);
    const reopened = createTestDb();
    try { expect(await getCoachingProvider(reopened, ownerId)).toBe(provider); }
    finally { await reopened.$disconnect(); }
  }
  await expect(saveCoachingProvider(db, "unsupported", ownerId)).rejects.toThrow();
  expect(await getCoachingProvider(db, ownerId)).toBe("ANTHROPIC");
});
it("switching AI coaching off closes only that user's reviews waiting for coaching, and switching back on keeps them closed", async () => {
  const other = await createTestOwner(db); others.push(other);
  const game = async (owner: string, data: object) => {
    const { id } = await createImportRepository(db, owner).create(parsePgn(`[Event "switch-${Math.random()}"]\n\n1. e4 e5 *`), "WHITE");
    await db.game.update({ where: { id }, data });
    return id;
  };
  const future = new Date(Date.now() + 60_000), past = new Date(Date.now() - 60_000);
  const waiting = await game(ownerId, { analysisStatus: "ENGINE_COMPLETED", analysisError: "No AI API key configured." });
  const abandoned = await game(ownerId, { analysisStatus: "AI_RUNNING", analysisToken: "old", analysisLeaseUntil: past });
  const running = await game(ownerId, { analysisStatus: "AI_RUNNING", analysisToken: "live", analysisLeaseUntil: future });
  const pending = await game(ownerId, { analysisStatus: "PENDING" });
  const theirs = await game(other, { analysisStatus: "ENGINE_COMPLETED" });
  const status = async (id: string) => (await db.game.findUniqueOrThrow({ where: { id }, select: { analysisStatus: true, analysisError: true, analysisToken: true } }));

  expect(await saveCoachingSelection(db, { provider: "OPENAI", model: "gpt-5.4", enabled: false }, ownerId)).toMatchObject({ enabled: false, provider: "OPENAI", model: "gpt-5.4" });
  expect(await status(waiting)).toEqual({ analysisStatus: "COMPLETED", analysisError: null, analysisToken: null });
  expect(await status(abandoned)).toEqual({ analysisStatus: "COMPLETED", analysisError: null, analysisToken: null });
  expect(await status(running)).toMatchObject({ analysisStatus: "AI_RUNNING", analysisToken: "live" });
  expect(await status(pending)).toMatchObject({ analysisStatus: "PENDING" });
  expect(await status(theirs)).toMatchObject({ analysisStatus: "ENGINE_COMPLETED" });
  expect(await getCoachingSelection(db, other)).toMatchObject({ enabled: true });

  // A provider-only save keeps the switch where it was.
  expect(await saveCoachingSelection(db, { provider: "ANTHROPIC" }, ownerId)).toMatchObject({ enabled: false, provider: "ANTHROPIC" });
  expect(await saveCoachingSelection(db, { provider: "ANTHROPIC", enabled: true }, ownerId)).toMatchObject({ enabled: true });
  expect(await status(waiting)).toMatchObject({ analysisStatus: "COMPLETED" });
});
