import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";

const origin = "http://127.0.0.1:3100";
const fixture = readFileSync("tests/fixtures/pgn/complete.pgn", "utf8");
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

// One journey and one account: sign-ups are limited to five a minute for the whole suite.
test("very wide screens fill the window with a taller board and side-by-side panels", async ({ page }) => {
  test.setTimeout(180_000);
  await expect.poll(async () => (await page.request.post("/api/auth/sign-up/email", {
    headers: { origin }, data: { name: "Wide tester", email: `e2e-${process.env.CHESS_E2E_RUN_ID}-${randomUUID()}@example.test`, password: "wide browser passphrase" },
  })).status(), { timeout: 65_000, intervals: [1000, 2000, 5000] }).toBe(200);
  await page.goto("/games/new");
  await page.getByLabel("Your color").selectOption("WHITE");
  await page.getByLabel("Game PGN").fill(fixture.replace('[White "Aljaz"]', `[White "E2E-${process.env.CHESS_E2E_RUN_ID}-wide-${randomUUID()}"]`));
  await page.getByRole("button", { name: "Import and Analyze" }).click();
  await expect(page.getByText("Saved analysis: 10 of 10 moves.", { exact: true })).toBeVisible();

  // Ordinary desktop: the review opens on its summary, then the coach and the engine share the panel behind tabs.
  const tabs = page.getByRole("tablist", { name: "Review panels" });
  const review = page.getByRole("img", { name: /^Game position/ });
  const region = async (name: string) => (await page.getByRole("region", { name, exact: true }).boundingBox())!;
  await expect(page.getByRole("region", { name: "Game summary", exact: true })).toBeVisible();
  const narrow = (await review.boundingBox())!.width;

  // Ultrawide: a board sized to the window height, the summary in the panel beside it and the engine beyond.
  await page.setViewportSize({ width: 3440, height: 1300 });
  const box = (await review.boundingBox())!;
  expect(box.width).toBeGreaterThan(narrow + 200);
  expect(box.y + box.height).toBeLessThanOrEqual(1300);
  const summary = await region("Game summary");
  expect(summary.x).toBeGreaterThan(box.x + box.width);
  expect(summary.y + summary.height).toBeLessThanOrEqual(1300);
  // The room left of the board holds the phase cards, which the panel shows only after the last move.
  const cards = await region("Review takeaways");
  expect(cards.x + cards.width).toBeLessThanOrEqual(box.x);
  await page.screenshot({ path: "test-results/wide-review-summary-3440.png", fullPage: true });

  // Move by move, everything is on screen at once: the review panel and then the engine right of the board.
  await page.getByRole("button", { name: "Start review" }).click();
  await expect(tabs).toHaveCount(0);
  for (const name of ["Game summary", "Review takeaways", "Coaching", "Moves", "Engine"]) await expect(page.getByRole("region", { name, exact: true })).toBeVisible();
  const docked = await region("Game summary"), coaching = await region("Coaching"), engine = await region("Engine");
  expect(docked.x + docked.width).toBeLessThanOrEqual(box.x);
  expect(coaching.x).toBeGreaterThan(box.x + box.width);
  expect(engine.x).toBeGreaterThanOrEqual(coaching.x + coaching.width);
  for (const part of [coaching, engine]) expect(part.y + part.height).toBeLessThanOrEqual(1300);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(tabs).toBeVisible();
  await page.setViewportSize({ width: 3440, height: 1300 });
  await page.getByRole("table", { name: "Game moves" }).getByRole("button", { name: /^3\. White Bb5/ }).click();
  await expect(page.getByText(/^Move 3\. Bb5 · Half-move 5 of 10/)).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: "test-results/wide-review-3440.png", fullPage: true });

  // Pages use the whole window instead of a centred column.
  await page.goto("/games");
  expect((await page.getByRole("heading", { name: "Game library" }).locator("xpath=ancestor::section").boundingBox())!.width).toBeGreaterThan(3000);
  expect(await fits(page)).toBe(true);

  for (const [url, name] of [["/play", /Stockfish play position/], ["/analysis", /Analysis position/]] as const) {
    await page.goto(url);
    const board = (await page.getByLabel(name).boundingBox())!;
    expect(board.width).toBeGreaterThan(900);
    expect(board.y + board.height).toBeLessThanOrEqual(1300);
    // The board sits mid-page with its controls on one side and the panel on the other.
    expect(Math.abs(board.x + board.width / 2 - (232 + 3440) / 2)).toBeLessThan(120);
    expect(await fits(page)).toBe(true);
    await page.screenshot({ path: `test-results/wide${url.replace("/", "-")}-3440.png`, fullPage: true });
  }
});
