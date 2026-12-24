import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";

const origin = "http://127.0.0.1:3100";
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const italian = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5";
// Two older Italians with 4. c3 and one with 4. b4, then a game that plays 4. d3 and meets the first one again by another move order.
const games: { pgn: string; userColor: "WHITE" | "BLACK" }[] = [
  { pgn: `[Date "2026.12.01"]\n\n${italian} 4. c3 Nf6 5. d3 d6 6. O-O h6 1-0`, userColor: "WHITE" },
  { pgn: `[Date "2026.12.10"]\n\n${italian} 4. c3 Nf6 5. d4 0-1`, userColor: "WHITE" },
  { pgn: `[Date "2026.12.12"]\n\n${italian} 4. b4 Bxb4 1/2-1/2`, userColor: "WHITE" },
  // From the other side of the board this is not the player's own history.
  { pgn: `[Date "2026.12.13"]\n\n${italian} 4. Nc3 1-0`, userColor: "BLACK" },
  { pgn: `[Date "2026.12.24"]\n\n${italian} 4. d3 Nf6 5. O-O d6 6. c3 a6 *`, userColor: "WHITE" },
];

// One journey and one account: sign-ups are limited to five a minute for the whole suite.
test("a review says what the player's other games played where a move is new", async ({ page }) => {
  test.setTimeout(180_000);
  await expect.poll(async () => (await page.request.post("/api/auth/sign-up/email", {
    headers: { origin }, data: { name: "Position history tester", email: `e2e-${process.env.CHESS_E2E_RUN_ID}-${randomUUID()}@example.test`, password: "position history passphrase" },
  })).status(), { timeout: 65_000, intervals: [1000, 2000, 5000] }).toBe(200);
  const ids: string[] = [];
  for (const data of games) {
    const response = await page.request.post("/api/games", { headers: { origin }, data });
    expect(response.status()).toBe(201);
    ids.push((await response.json()).gameId);
  }
  const reviewed = ids[ids.length - 1];

  // Moves the other games played too pass in silence.
  await page.goto(`/games/${reviewed}?ply=6`);
  const coach = page.getByRole("region", { name: "Coaching" });
  await expect(coach).toBeVisible();
  await expect(coach).not.toContainText("other game");
  await page.keyboard.press("ArrowRight");
  await expect(coach).toContainText("New for you");
  await expect(coach).toContainText("You have had this position in 3 other games and played:");
  await expect(coach.getByRole("listitem")).toContainText(["4. c32 games", "4. b41 game"]);
  await expect(coach.getByRole("listitem").first()).toContainText("1 win, 0 draws, 1 loss");
  await page.screenshot({ path: "test-results/position-history-own.png", fullPage: true });

  // After the transposition the opponent's move is the new one.
  await page.goto(`/games/${reviewed}?ply=12`);
  await expect(coach).toContainText("New from your opponent");
  await expect(coach).toContainText("You have faced this position in 1 other game, where your opponent played:");
  await page.screenshot({ path: "test-results/position-history-opponent.png", fullPage: true });
  // The move leads to the game it was played in, at that move.
  await coach.getByRole("link", { name: "6… h6" }).click();
  await expect(page).toHaveURL(new RegExp(`/games/${ids[0]}\\?ply=12$`));
  await expect(page.getByRole("region", { name: "Coaching" })).toContainText("You have faced this position in 1 other game");

  // The closing cards name the first new move.
  await page.goto(`/games/${reviewed}?ply=13`);
  await page.getByRole("button", { name: /Finish review/ }).click();
  await expect(page.getByRole("article", { name: "Opening" })).toContainText("Your other games went the same way until 4. d3, a new move from you.");

  // Ultrawide and phone: the note fits its panel.
  for (const [width, height] of [[3440, 1300], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`/games/${reviewed}?ply=7`);
    await expect(page.getByRole("region", { name: "Coaching" })).toContainText("New for you");
    expect(await fits(page)).toBe(true);
    await page.screenshot({ path: `test-results/position-history-${width}.png`, fullPage: true });
  }
});
