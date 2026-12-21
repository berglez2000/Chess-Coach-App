import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";

const origin = "http://127.0.0.1:3100";
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const najdorf = "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. h4 h5 7. Rh3 Rh7";
// Three Sicilians (a win and a draw as White, a win as Black), a lost Italian, and an unfinished game from a set-up position.
const games: { pgn: string; userColor: "WHITE" | "BLACK" }[] = [
  { pgn: '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 *', userColor: "WHITE" },
  { pgn: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 0-1", userColor: "WHITE" },
  { pgn: "1. e4 c5 2. Nf3 Nc6 0-1", userColor: "BLACK" },
  { pgn: "1. e4 c5 2. c3 Nf6 1/2-1/2", userColor: "WHITE" },
  // The headers of other sites are not where the name comes from.
  { pgn: `[Opening "Foo Opening"]\n[ECO "A00"]\n[ECOUrl "https://www.chess.com/openings/Foo-Opening"]\n\n${najdorf} 1-0`, userColor: "WHITE" },
];

// One journey and one account: sign-ups are limited to five a minute for the whole suite.
test("games get our opening names, are grouped by opening family, and fit wide and phone screens", async ({ page }) => {
  test.setTimeout(180_000);
  await expect.poll(async () => (await page.request.post("/api/auth/sign-up/email", {
    headers: { origin }, data: { name: "Opening names tester", email: `e2e-${process.env.CHESS_E2E_RUN_ID}-${randomUUID()}@example.test`, password: "opening names passphrase" },
  })).status(), { timeout: 65_000, intervals: [1000, 2000, 5000] }).toBe(200);
  const ids: string[] = [];
  for (const data of games) {
    const response = await page.request.post("/api/games", { headers: { origin }, data });
    expect(response.status()).toBe(201);
    ids.push((await response.json()).gameId);
  }
  const reviewId = ids[ids.length - 1];

  // The library names every game and links the name to its family.
  await page.goto("/games");
  const library = page.getByRole("list").filter({ has: page.getByRole("link", { name: "Italian Game: Giuoco Piano" }) });
  await expect(library.getByRole("listitem")).toHaveCount(5);
  await expect(page.getByText("Foo Opening")).toHaveCount(0);
  await expect(library.getByRole("link", { name: "Unknown opening" })).toBeVisible();
  // The card around it opens the review; the name itself must lead to the family.
  await library.getByRole("link", { name: "Sicilian Defense: Najdorf Variation" }).click();
  await expect(page).toHaveURL(/\/games\?family=Sicilian%20Defense$/);
  await expect(page.getByRole("heading", { name: "Sicilian Defense — 3 games" })).toBeVisible();
  await expect(page.getByRole("list").filter({ has: page.getByRole("link", { name: "Sicilian Defense: Alapin Variation" }) }).getByRole("listitem")).toHaveCount(3);
  const results = page.getByLabel("Your results in Sicilian Defense");
  await expect(results).toContainText("1 win, 1 draw, 0 losses");
  await expect(results).toContainText("1 win, 0 draws, 0 losses");
  await expect(results).toContainText("83%");
  await page.getByRole("link", { name: "Clear filter" }).click();
  await expect(page).toHaveURL(/\/games$/);
  await expect(page.getByRole("heading", { name: /^Game library/ })).toBeVisible();

  // The overview: one row per family, the most played first, games without a name last.
  await page.getByRole("link", { name: /Results by opening/ }).click();
  await expect(page.getByRole("heading", { name: "Results by opening" })).toBeVisible();
  const rows = page.getByRole("table").locator("tbody tr");
  await expect(rows.locator("th")).toHaveText(["Sicilian Defense", "Italian Game", "Unknown opening"]);
  await expect(rows.nth(0).getByRole("cell")).toContainText(["3", "1 win, 1 draw, 0 losses", "1 win, 0 draws, 0 losses", "83%"]);
  await expect(rows.nth(1).getByRole("cell")).toContainText(["1", "0 wins, 0 draws, 1 loss", "No finished games", "0%"]);
  await expect(rows.nth(2).getByRole("cell")).toContainText(["1", "No finished games", "No finished games", "—"]);
  await rows.nth(1).getByRole("link", { name: "Italian Game" }).click();
  await expect(page.getByRole("heading", { name: "Italian Game — 1 game" })).toBeVisible();
  await page.goto("/games?family=Unknown%20opening");
  await expect(page.getByRole("heading", { name: "Unknown opening — 1 game" })).toBeVisible();

  // The review names the opening as far as the selected move has taken it, and leads back to the family.
  await page.goto(`/games/${reviewId}`);
  const opening = page.getByTitle("All my games in this opening");
  await expect(opening).toHaveText("Sicilian Defense: Najdorf Variation");
  await page.keyboard.press("ArrowRight");
  await expect(opening).toHaveText("King's Pawn Game");
  await page.keyboard.press("ArrowRight");
  await expect(opening).toHaveText("Sicilian Defense");
  await page.goto(`/games/${reviewId}?ply=14`);
  await expect(opening).toHaveText("Sicilian Defense: Najdorf Variation");
  await page.getByText("Game info").click();
  await expect(page.getByText("Sicilian Defense: Najdorf Variation (B90)")).toBeVisible();
  await page.getByRole("link", { name: "All my games in this opening" }).click();
  await expect(page.getByRole("heading", { name: "Sicilian Defense — 3 games" })).toBeVisible();
  await page.goto(`/games/${ids[0]}`);
  await expect(page.getByRole("heading", { name: "White vs. Black" })).toBeVisible();
  await expect(opening).toHaveCount(0);
  await page.getByText("Game info").click();
  await expect(page.getByText("Unknown opening", { exact: true }).first()).toBeVisible();

  // Ultrawide and phone: nothing spills sideways, and the overview uses the width it is given.
  for (const [width, height] of [[3440, 1300], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/games/openings");
    const table = (await page.getByRole("table").boundingBox())!;
    expect(table.width).toBeGreaterThan(width * 0.9 - 232);
    expect(await fits(page)).toBe(true);
    await page.screenshot({ path: `test-results/opening-results-${width}.png`, fullPage: true });
    await page.goto("/games?family=Sicilian%20Defense");
    await expect(page.getByRole("heading", { name: "Sicilian Defense — 3 games" })).toBeVisible();
    expect(await fits(page)).toBe(true);
    await page.screenshot({ path: `test-results/opening-family-${width}.png`, fullPage: true });
    await page.goto(`/games/${reviewId}?ply=10`);
    await expect(opening).toHaveText("Sicilian Defense: Najdorf Variation");
    expect(await fits(page)).toBe(true);
    await page.screenshot({ path: `test-results/opening-review-${width}.png`, fullPage: true });
  }
});
