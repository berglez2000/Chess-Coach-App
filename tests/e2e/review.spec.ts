import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { Chess } from "chess.js";
import { execFileSync } from "node:child_process";
import type { Prisma } from "../../generated/prisma/client";

type StoredGame = Prisma.GameGetPayload<{ include: { moves: { include: { engineAnalysis: true; coachingAnnotation: true } } } }>;
function database(action: "read", id: string): StoredGame;
function database(action: "delete", id: string): void;
function database(action: "read" | "delete", id: string): StoredGame | undefined {
  const output = execFileSync(process.execPath, ["--import", "tsx", "tests/support/e2e-database.mts", action, id], { encoding: "utf8" });
  return action === "read" ? JSON.parse(output) : undefined;
}
function engineRows(id: string) { return database("read", id).moves.map(move => move.engineAnalysis); }
function annotationCount(id: string) { return database("read", id).moves.filter(move => move.coachingAnnotation).length; }
const ids: string[] = [];
const fixture = readFileSync("tests/fixtures/pgn/complete.pgn", "utf8");

test.beforeEach(async ({ page }) => {
  // This file signs up as often as the shared limit allows in a minute, so a sign-up may have to wait for the window.
  test.setTimeout(125_000);
  const email = `e2e-${process.env.CHESS_E2E_RUN_ID}-${randomUUID()}@example.test`;
  await expect.poll(async () => (await page.request.post("/api/auth/sign-up/email", {
    headers: { origin: "http://127.0.0.1:3100" },
    data: { name: "Review tester", email, password: "browser test passphrase" },
  })).status(), { timeout: 65_000, intervals: [1000, 2000, 5000] }).toBe(200);
});

test.afterEach(async () => {
  for (const id of ids.splice(0)) database("delete", id);
});

async function expectBoard(page: Page, fen: string) {
  const expected = new Chess(fen).board().flatMap(row => row.flatMap(piece =>
    piece ? [`${piece.square}:${piece.color}${piece.type.toUpperCase()}`] : [])).sort();
  // Read the rendered chessboard, not a FEN test attribute or a mocked component.
  await expect.poll(() => page.getByRole("img", { name: /Game position/ }).locator("[data-square] [data-piece]").evaluateAll(pieces =>
    pieces.map(piece => `${piece.closest("[data-square]")?.getAttribute("data-square")}:${piece.getAttribute("data-piece")}`).sort(),
  )).toEqual(expected);
}

for (const color of ["WHITE", "BLACK"] as const) {
  test(`${color}: validation, saved review, synchronized coaching and AI-only retry`, async ({ page }) => {
    if (color === "BLACK") await page.setViewportSize({ width: 390, height: 844 });
    const player = `E2E-${process.env.CHESS_E2E_RUN_ID}-${color}-${randomUUID()}`;
    const provider = color === "WHITE" ? "ANTHROPIC" : "OPENAI";
    await page.goto("/settings");
    await page.getByLabel("Coaching provider").selectOption(provider);
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByRole("status")).toHaveText("Coaching settings saved.");
    await page.reload();
    await expect(page.getByLabel("Coaching provider")).toHaveValue(provider);
    await page.goto("/games/new");
    await page.getByLabel("Your color").selectOption(color);
    await page.getByLabel("Game PGN").fill("1. e5 *");
    await page.getByRole("button", { name: "Import and Analyze" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByLabel("Your color")).toHaveValue(color);
    await expect(page.getByLabel("Game PGN")).toHaveValue("1. e5 *");
    await expect(page).toHaveURL(/\/games\/new$/);

    await page.getByLabel("Game PGN").fill(fixture.replace('[White "Aljaz"]', `[White "${player}"]`).replace('[Event "Local rapid"]', `[Event "Initial provider: ${provider}"]`));
    await page.getByRole("button", { name: "Import and Analyze" }).click();
    await expect(page).toHaveURL(/\/games\/[a-z0-9-]{20,}(?:\?.*)?$/);
    const id = new URL(page.url()).pathname.split("/").at(-1)!;
    ids.push(id);
    await expect(page.getByRole("region", { name: "Game analysis" })).toContainText("AI service error. Engine review is available. Please retry.");
    await expect(page.getByText("Saved analysis: 10 of 10 moves.", { exact: true })).toBeVisible();
    // The synthetic engine has every mover lose 50cp from +25, so both players rate the same.
    for (const side of ["White", "Black"]) await expect(page.getByRole("group", { name: `${side} accuracy` })).toContainText("82.3%");
    await expect(page.getByRole("group", { name: `${color === "WHITE" ? "White" : "Black"} accuracy` })).toContainText("(you)");
    await expect(page.getByRole("img", { name: `Game position, ${color === "WHITE" ? "White" : "Black"} at the bottom` })).toBeVisible();
    // The review opens on its summary: the scoreboard and one way in, without the move list.
    const summary = page.getByRole("region", { name: "Game summary", exact: true });
    await expect(summary.getByRole("row", { name: /Blunder/ }).getByRole("cell")).toHaveText(["0", "0"]);
    await expect(summary.getByRole("row", { name: /Opening/ }).getByRole("cell")).toHaveText(["82.3%", "82.3%"]);
    await expect(page.getByRole("table", { name: "Game moves" })).toHaveCount(0);
    const engineBefore = engineRows(id);
    expect(engineBefore).toHaveLength(10);
    expect(annotationCount(id)).toBe(0);

    await page.reload();
    await expect(page.getByRole("button", { name: "Retry coaching", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Retry coaching", exact: true }).click();
    await expect(page.getByText("Deterministic coaching fixture: review candidate moves before committing.")).toBeVisible();
    const stored = database("read", id);
    expect(stored.userColor).toBe(color);
    expect(stored.analysisStatus).toBe("COMPLETED");
    expect(stored.coachingProvider).toBe(provider);
    expect(stored.coachingModel).toBe(`e2e-${provider}-fixture`);
    expect(engineRows(id)).toEqual(engineBefore);
    const annotated = stored.moves.filter(move => move.coachingAnnotation);
    expect(annotated.length).toBeGreaterThan(0);
    expect(annotationCount(id)).toBe(annotated.length);

    const move = annotated.find(move => move.color === color)!;
    expect(move).toBeDefined();
    const direct = page.getByRole("table", { name: "Game moves" }).getByRole("button", { name: new RegExp(`^${move.moveNumber}\\. ${color === "WHITE" ? "White" : "Black"} ${move.san}`) });
    await page.screenshot({ path: `test-results/review-summary-${color}.png`, fullPage: true });
    await page.getByRole("button", { name: "Start review" }).click();
    await expect(summary).toHaveCount(0);
    await direct.click();
    await expectBoard(page, move.fenAfter);
    await expect(direct).toHaveAttribute("aria-current", "step");
    const coaching = page.getByRole("region", { name: "Coaching", exact: true });
    // The coach gives its verdict and one sentence; the explanation and the line it follows wait for a click.
    await expect(coaching).toContainText(`${move.san} is good`);
    await expect(coaching).toContainText(`Fixture lesson at ply ${move.ply}`);
    await expect(coaching).not.toContainText("The supplied engine facts");
    await page.getByRole("button", { name: "Explain", exact: true }).click();
    await expect(coaching).toContainText(`The supplied engine facts identify a loss at ply ${move.ply}.`);
    await expect(page.getByRole("navigation", { name: "What happens next" }).getByRole("button").first()).toHaveText(move.san);
    await page.getByRole("button", { name: "Got it", exact: true }).click();
    await expectBoard(page, move.fenAfter);
    await page.getByRole("tab", { name: "Engine", exact: true }).click();
    await expect(page.getByRole("region", { name: "Engine analysis" })).toContainText("50 cp");
    await page.getByRole("tab", { name: "Coaching", exact: true }).click();

    const ordinary = stored.moves.find(move => !move.coachingAnnotation)!;
    await page.getByRole("table", { name: "Game moves" }).getByRole("button", { name: new RegExp(`^${ordinary.moveNumber}\\. ${ordinary.color === "WHITE" ? "White" : "Black"} ${ordinary.san}`) }).click();
    await expectBoard(page, ordinary.fenAfter);
    await expect(coaching).toContainText(new RegExp(`${ordinary.san.replace("+", "\\+")} is (good|best)`));
    await expect(coaching).not.toContainText("Fixture lesson");

    await direct.click();
    await expectBoard(page, move.fenAfter);
    await expect(coaching).toContainText(`Fixture lesson at ply ${move.ply}`);
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await expectBoard(page, stored.initialFen);
    await page.getByText("Read full review", { exact: true }).click();
    await page.getByRole("navigation", { name: "Annotated moments" }).getByRole("button", { name: `Go to move ${move.moveNumber}${color === "WHITE" ? "." : "…"} ${move.san} — good`, exact: true }).click();
    await expectBoard(page, move.fenAfter);
    await expect(coaching).toContainText(`Fixture lesson at ply ${move.ply}`);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expectBoard(page, stored.moves[move.ply].fenAfter);
    await page.keyboard.press("ArrowLeft");
    await expectBoard(page, move.fenAfter);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // After the last move come the closing cards, which lead back to the summary.
    await page.getByRole("button", { name: "End", exact: true }).click();
    await page.getByRole("button", { name: "Finish review" }).click();
    const closing = page.getByRole("region", { name: "Review takeaways" });
    await expect(closing.getByRole("article", { name: "Opening" })).toContainText("Ruy Lopez");
    await expect(closing.getByRole("article", { name: "Opening" })).toContainText("No slips from you here.");
    await expect(closing.getByRole("article", { name: "Opening" })).toContainText(`Lesson from ${move.moveNumber}${color === "WHITE" ? "." : "…"} ${move.san}`);
    await expect(closing.getByRole("link", { name: "Your games" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/review-closing-${color}.png`, fullPage: true });
    await closing.getByRole("button", { name: "Game summary" }).click();
    await expect(summary.getByRole("button", { name: "Continue review" })).toBeVisible();

    await page.goto("/games");
    await page.getByRole("link").filter({ hasText: player }).click();
    await expect(page).toHaveURL(new RegExp(`/games/${id}$`));
    await expect(page.getByText("Deterministic coaching fixture: review candidate moves before committing.")).toBeVisible();
    await page.reload();
    await expect(page.getByText("Saved analysis: 10 of 10 moves.", { exact: true })).toBeVisible();
    const conflict = await page.request.post(`/api/games/${id}/analyze`, { headers: { origin: "http://127.0.0.1:3100" } });
    expect(conflict.status()).toBe(409);
    expect(annotationCount(id)).toBe(annotated.length);

    // Saving a different default does not mutate this completed review.
    const replacementProvider = provider === "ANTHROPIC" ? "OPENAI" : "ANTHROPIC";
    await page.goto("/settings");
    await page.getByLabel("Coaching provider").selectOption(replacementProvider);
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByRole("status")).toHaveText("Coaching settings saved.");
    expect(database("read", id).coachingProvider).toBe(provider);
    const originalAnnotations = database("read", id).moves.map(m => m.coachingAnnotation);
    await page.goto(`/games/${id}`);
    await page.getByText("Review options", { exact: true }).click();
    await page.getByText("Read full review", { exact: true }).click();
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith(`/api/games/${id}/coaching`) && response.request().method() === "POST"),
      page.getByRole("button", { name: "Regenerate coaching" }).click(),
    ]);
    await expect(page.getByRole("region", { name: "Game analysis" })).toContainText("AI service error");
    expect(database("read", id).moves.map(m => m.coachingAnnotation)).toEqual(originalAnnotations);
    expect(database("read", id).coachingProvider).toBe(provider);
    await expect(page.getByRole("button", { name: "Regenerate coaching" })).toBeEnabled();
    const staleRevision = database("read", id).coachingRevision;
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith(`/api/games/${id}/coaching`) && response.request().method() === "POST"),
      page.getByRole("button", { name: "Regenerate coaching" }).click(),
    ]);
    await expect(page.getByText(`Coached by ${replacementProvider === "OPENAI" ? "OpenAI (GPT)" : "Anthropic (Claude)"} · e2e-${replacementProvider}-fixture`)).toBeVisible();
    const replaced = database("read", id);
    expect(replaced.coachingProvider).toBe(replacementProvider);
    expect(annotationCount(id)).toBe(1);
    expect(replaced.moves.filter(m => m.coachingAnnotation).every(m => m.coachingAnnotation?.provider === replacementProvider)).toBe(true);
    expect(engineRows(id)).toEqual(engineBefore);
    expect((await page.request.post(`/api/games/${id}/coaching`, { headers: { origin: "http://127.0.0.1:3100" }, data: { expectedRevision: staleRevision } })).status()).toBe(409);
    await page.reload();
    await page.getByText("Read full review", { exact: true }).click();
    await expect(page.getByText(`Coached by ${replacementProvider === "OPENAI" ? "OpenAI (GPT)" : "Anthropic (Claude)"} · e2e-${replacementProvider}-fixture`)).toBeVisible();
  });
}

test("unavailable provider shows configuration guidance and preserves engine review", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("listitem").filter({ hasText: "OpenAI (GPT)" })).toContainText("Unavailable");
  await page.getByLabel("Coaching provider").selectOption("OPENAI");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("status")).toHaveText("Coaching settings saved.");
  await page.goto("/games/new");
  await page.getByLabel("Your color").selectOption("WHITE");
  await page.getByLabel("Game PGN").fill(fixture.replace('[White "Aljaz"]', `[White "E2E-${process.env.CHESS_E2E_RUN_ID}-MISSING"]`).replace('[Event "Local rapid"]', '[Event "Missing-key fixture"]'));
  await page.getByRole("button", { name: "Import and Analyze" }).click();
  await expect(page).toHaveURL(/\/games\/[a-z0-9-]{20,}(?:\?.*)?$/);
  const id = new URL(page.url()).pathname.split("/").at(-1)!;
  ids.push(id);
  await expect(page.getByRole("region", { name: "Game analysis" })).toContainText("OPENAI_API_KEY");
  await expect(page.getByText("Saved analysis: 10 of 10 moves.", { exact: true })).toBeVisible();
  expect(database("read", id).analysisStatus).toBe("ENGINE_COMPLETED");
  await page.reload();
  await expect(page.getByRole("button", { name: "Retry coaching", exact: true })).toBeEnabled();
});

test("AI coaching off: a review ends on the Stockfish results, coaching can be added once it is back on, and the review can be run again", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "API keys" })).toBeVisible();
  await page.getByRole("checkbox", { name: "Use AI coaching" }).uncheck();
  await expect(page.getByLabel("Coaching provider")).toHaveCount(0);
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("status")).toHaveText("Coaching settings saved.");
  await expect(page.getByText(/Saved default/)).toContainText("AI coaching off");
  await expect(page.getByRole("heading", { name: "API keys" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Use AI coaching" })).not.toBeChecked();
  await page.screenshot({ path: "test-results/settings-coaching-off.png", fullPage: true });

  await page.goto("/learning/plan");
  await expect(page.getByText(/AI coaching is turned off/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Generate/ })).toHaveCount(0);

  await page.goto("/games/new");
  await page.getByLabel("Your color").selectOption("WHITE");
  await page.getByLabel("Game PGN").fill(fixture.replace('[White "Aljaz"]', `[White "E2E-${process.env.CHESS_E2E_RUN_ID}-OFF"]`).replace('[Event "Local rapid"]', '[Event "Initial provider: ANTHROPIC"]'));
  await page.getByRole("button", { name: "Import and Analyze" }).click();
  await expect(page).toHaveURL(/\/games\/[a-z0-9-]{20,}(?:\?.*)?$/);
  const id = new URL(page.url()).pathname.split("/").at(-1)!;
  ids.push(id);
  // The review is finished by the engine alone: no coaching stage, no error, nothing to retry.
  const analysis = page.getByRole("region", { name: "Game analysis" });
  await expect(analysis.getByRole("status")).toHaveText("✓ Review ready");
  await expect(analysis.getByRole("button")).toHaveCount(0);
  await expect(analysis).not.toContainText(/\bAI\b|coaching/i);
  // The only option of such a review is to run it again.
  await analysis.getByText("Review options", { exact: true }).click();
  await expect(analysis.getByRole("button")).toHaveText(["Analyze again"]);
  await analysis.getByText("Review options", { exact: true }).click();
  await expect(page.getByText("Saved analysis: 10 of 10 moves.", { exact: true })).toBeVisible();
  const stored = database("read", id);
  expect(stored.analysisStatus).toBe("COMPLETED");
  expect(stored.analysisError).toBeNull();
  expect(stored.coachingSummary).toBeNull();
  expect(annotationCount(id)).toBe(0);
  const engineBefore = engineRows(id);
  expect(engineBefore).toHaveLength(10);
  await expect(page.getByText("Read full review", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByRole("button", { name: "Next move" }).click();
  await expect(page.getByRole("tab", { name: "Review", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Coaching", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Review", exact: true })).toContainText(/ is (good|best)/);
  await page.screenshot({ path: "test-results/review-coaching-off.png", fullPage: true });
  // The regeneration endpoint refuses too, so a stale page cannot start an AI request.
  const refused = await page.request.post(`/api/games/${id}/coaching`, { headers: { origin: "http://127.0.0.1:3100" }, data: { expectedRevision: 0 } });
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toEqual({ error: { message: "AI coaching is turned off in Settings." } });
  await page.goto("/games");
  await expect(page.getByRole("link", { name: new RegExp(`E2E-${process.env.CHESS_E2E_RUN_ID}-OFF`) }).first()).toBeVisible();

  await page.goto("/settings");
  await page.getByRole("checkbox", { name: "Use AI coaching" }).check();
  await expect(page.getByLabel("Coaching provider")).toHaveValue("ANTHROPIC");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("status")).toHaveText("Coaching settings saved.");
  await expect(page.getByRole("heading", { name: "API keys" })).toBeVisible();
  await page.goto(`/games/${id}`);
  await page.getByText("Review options", { exact: true }).click();
  // The fixture provider fails a first request, which leaves the usual coaching retry.
  await page.getByRole("button", { name: "Add AI coaching", exact: true }).click();
  await expect(analysis).toContainText("AI service error. Engine review is available. Please retry.");
  await page.reload();
  await page.getByRole("button", { name: "Retry coaching", exact: true }).click();
  await expect(page.getByText("Deterministic coaching fixture: review candidate moves before committing.")).toBeVisible();
  expect(database("read", id).analysisStatus).toBe("COMPLETED");
  expect(annotationCount(id)).toBeGreaterThan(0);
  expect(engineRows(id)).toEqual(engineBefore);

  // Analyze again: every engine result is replaced and the coaching is written again for the new results.
  const runAgain = async () => {
    await page.goto(`/games/${id}`);
    await page.getByText("Review options", { exact: true }).click();
    const finished = page.waitForResponse(response => response.url().endsWith(`/api/games/${id}/analyze`) && response.request().method() === "POST");
    const text = await analysis.getByText(/Analyze again to run Stockfish/).textContent();
    await page.screenshot({ path: `test-results/review-analyze-again-${text!.includes("removed") ? "coaching-off" : "coaching-on"}.png`, fullPage: true });
    await page.getByRole("button", { name: "Analyze again", exact: true }).click();
    const response = await finished;
    expect(response.request().postDataJSON()).toEqual({ again: true });
    expect(response.status()).toBe(200);
    await expect(analysis.getByRole("status")).toHaveText("✓ Review ready");
    return text;
  };
  const revision = database("read", id).coachingRevision;
  expect(await runAgain()).toContain("The coaching is written again for the new results, with a new AI request.");
  const again = database("read", id);
  expect(again).toMatchObject({ analysisStatus: "COMPLETED", analysisError: null, coachingRevision: revision + 1, coachingSummary: "Deterministic coaching fixture: review candidate moves before committing." });
  expect(annotationCount(id)).toBeGreaterThan(0);
  const engineAgain = engineRows(id);
  expect(engineAgain.map(row => row!.id)).toEqual(engineBefore.map(row => row!.id));
  expect(new Set(engineAgain.map(row => row!.runId)).size).toBe(1);
  expect(engineAgain[0]!.runId).not.toBe(engineBefore[0]!.runId);
  await expect(page.getByText("Saved analysis: 10 of 10 moves.", { exact: true })).toBeVisible();
  await expect(page.getByText("Deterministic coaching fixture: review candidate moves before committing.")).toBeVisible();

  // With AI coaching off, running it again leaves the engine results alone: the old coaching goes and none replaces it.
  await page.goto("/settings");
  await page.getByRole("checkbox", { name: "Use AI coaching" }).uncheck();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("status")).toHaveText("Coaching settings saved.");
  expect(await runAgain()).toContain("is removed; AI coaching is off in Settings, so none replaces it.");
  const engineOnly = database("read", id);
  expect(engineOnly).toMatchObject({ analysisStatus: "COMPLETED", analysisError: null, coachingSummary: null, coachingRevision: revision + 1 });
  expect(annotationCount(id)).toBe(0);
  expect(engineRows(id)).toHaveLength(10);
  expect(engineRows(id)[0]!.runId).not.toBe(engineAgain[0]!.runId);
  await expect(analysis).not.toContainText(/\bAI\b|coaching/i);
});

test("optional PGN ratings and clocks survive saving and the review fits desktop and mobile", async ({ page }) => {
  const player = `E2E-${process.env.CHESS_E2E_RUN_ID}-ratings`;
  const response = await page.request.post("/api/games", {
    headers: { origin: "http://127.0.0.1:3100" },
    data: { userColor: "WHITE", pgn: '[White "Aljaz"]\n[Black "Opponent"]\n[WhiteElo "1719"]\n[BlackElo "1742"]\n[Opening "King’s Pawn"]\n[TimeControl "600+5"]\n1. e4 {[%clk 0:09:58]} e5 {[%clk 0:09:55]} 2. Nf3 *'.replace('[White "Aljaz"]', `[White "${player}"]`) },
  });
  expect(response.status()).toBe(201);
  const { gameId } = await response.json();
  ids.push(gameId);
  await page.goto(`/games/${gameId}?ply=2`);
  await expect(page.getByText("(1719)", { exact: true })).toBeVisible();
  await expect(page.getByText("(1742)", { exact: true })).toBeVisible();
  await expect(page.getByLabel(`${player} clock`, { exact: true })).toHaveText("9:58");
  await expect(page.getByLabel("Opponent clock", { exact: true })).toHaveText("9:55");
  await page.reload();
  await expect(page.getByLabel(`${player} clock`, { exact: true })).toHaveText("9:58");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(page.getByRole("img", { name: /Game position/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/game-review-${width}.png`, fullPage: true });
  }
  // On a desktop the whole review is on screen at once: nothing needed to step through a game is below the fold.
  for (const [width, height] of [[1440, 1000], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    for (const part of [page.getByRole("img", { name: /Game position/ }), page.getByRole("region", { name: "Coaching", exact: true }), page.getByRole("navigation", { name: "Move navigation" })]) {
      const box = (await part.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
  }
  await page.getByRole("tab", { name: "Engine", exact: true }).click();
  await expect(page.getByRole("tabpanel", { name: "Engine", exact: true })).toContainText("No saved engine analysis");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByLabel(`${player} clock`, { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Opponent clock", { exact: true })).toHaveText("9:55");
});
