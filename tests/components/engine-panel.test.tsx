import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { GameReview } from "@/components/games/game-review";
import { EnginePanel, formatEvaluation } from "@/components/games/engine-panel";
import { boardTheme } from "@/components/chess/board-theme";
import { parsePgn } from "@/lib/pgn/parse";
import type { ReviewAnalysis } from "@/lib/analysis/review";
import type { ReviewGame } from "@/types/saved-game";
const analysis: ReviewAnalysis = {
  before: { perspective: "WHITE", score: { kind: "cp", value: 50, bound: "exact" }, depth: 12, pv: ["d2d4"] },
  after: { perspective: "WHITE", score: { kind: "cp", value: -75, bound: "exact" }, depth: 12, pv: ["e7e5", "g1f3"] },
  quality: "blunder", reason: "cp_loss", cpLoss: 125, bestMoveSan: "d4", pvSan: ["d4", "d5"], runId: "run1", analyzedAt: "2026-09-22T00:00:00.000Z",
};
// White gives up 11.5 points of winning chances with 1. e4 here: a mistake, though 125 centipawns once counted as a blunder.
it.each(["WHITE", "BLACK"] as const)("synchronizes marker, board and after-move panel for %s", async color => {
  const parsed = parsePgn("1. e4 e5 *");
  const game: ReviewGame = { ...parsed, moves: parsed.moves.map((move, index) => ({ ...move, analysis: index === 0 ? analysis : null })) };
  const { container } = render(<GameReview game={game} userColor={color} status="ENGINE_COMPLETED" />);
  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  fireEvent.click(screen.getByRole("tab", { name: "Engine" }));
  expect(screen.getByText("Starting position").nextElementSibling).toHaveTextContent("+0.50 pawns");
  expect(screen.getByRole("img", { name: "Stockfish evaluation: +0.50 pawns" })).toBeVisible();
  expect(screen.getByText(/1 of 2 moves \(partial\)/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "1. White e4 — mistake" }));
  expect(screen.getByText("Before the move").nextElementSibling).toHaveTextContent("+0.50 pawns");
  expect(screen.getByText("After the move").nextElementSibling).toHaveTextContent("-0.75 pawns");
  expect(screen.getByText("Given up").nextElementSibling).toHaveTextContent("125 cp · 11.5% winning chances");
  expect(screen.getByText("Verdict").nextElementSibling).toHaveTextContent("Mistake");
  expect(screen.getByText("Engine’s choice").nextElementSibling).toHaveTextContent("d4");
  expect(screen.getByRole("img", { name: "Stockfish evaluation: -0.75 pawns" })).toBeVisible();
  expect(screen.getByRole("img", { name: /Game position/ })).toHaveAccessibleName(/move quality mistake on e4/);
  await waitFor(() => expect(container.querySelector('[data-square="e4"] [data-piece="wP"]')).not.toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "End" }));
  expect(screen.getByText(/No saved engine analysis/)).toBeVisible();
  expect(screen.queryByText(/125 cp/)).toBeNull();
  expect(screen.getByRole("img", { name: "Stockfish evaluation: Not available" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  expect(screen.getByText("Starting position")).toBeVisible();
  expect(screen.getByRole("img", { name: "Stockfish evaluation: +0.50 pawns" })).toBeVisible();
});
it("renders mate, checkmate, bounds and missing scores distinctly", () => {
  expect(formatEvaluation(null)).toBe("Not available");
  expect(formatEvaluation({ perspective: "WHITE", depth: 10, pv: [], score: { kind: "mate", value: -3, winner: "BLACK", bound: "exact" } })).toBe("Black mates in 3");
  expect(formatEvaluation({ perspective: "WHITE", depth: 0, pv: [], score: { kind: "mate", value: 0, winner: "BLACK", bound: "exact" } })).toBe("Black has delivered checkmate");
  expect(formatEvaluation({ perspective: "WHITE", depth: 10, pv: [], score: { kind: "cp", value: -20, bound: "upper" } })).toBe("Upper bound: -0.20 pawns");
  render(<EnginePanel analysis={{ ...analysis, quality: "unknown", cpLoss: null, after: null }} />);
  expect(screen.getByText(/Not rated/)).toBeVisible();
  expect(screen.getByText("Not measured in centipawns")).toBeVisible();
  expect(screen.getByText("After the move").nextElementSibling).toHaveTextContent("Not available");
});
it("warns about results from mixed partial retry runs", () => {
  const parsed = parsePgn("1. e4 e5 *");
  render(<GameReview userColor="WHITE" status="ENGINE_COMPLETED" game={{ ...parsed, moves: parsed.moves.map((move, i) => ({ ...move, analysis: { ...analysis, runId: `run${i}` } })) }} />);
  fireEvent.click(screen.getByText("Game info"));
  expect(screen.getByText(/multiple analysis runs/)).toBeVisible();
});

function mistakeReview(userColor: "WHITE" | "BLACK" = "WHITE") {
  const parsed = parsePgn("1. e4 e5 *");
  const game: ReviewGame = { ...parsed, moves: parsed.moves.map((move, i) => ({ ...move, analysis: i === 0 ? analysis : null })) };
  const saved = JSON.stringify(game);
  const view = render(<GameReview game={game} userColor={userColor} status="COMPLETED" />);
  const piece = (square: string, value: string | null) => waitFor(() => expect(view.container.querySelector(`[data-square="${square}"] [data-piece]`)?.getAttribute("data-piece") ?? null).toBe(value));
  return { ...view, piece, unchanged: () => expect(JSON.stringify(game)).toBe(saved) };
}
const arrowColors = () => [...document.querySelectorAll("path[marker-end]")].map(arrow => arrow.getAttribute("stroke"));

it("jumps to the player's own key moments and shows the verdict, the better move and its punishment on the board", () => {
  mistakeReview();
  expect(screen.getByRole("region", { name: "Game summary" })).toHaveTextContent("1 key moment in your play");
  expect(arrowColors()).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Review key moments (1)" }));
  expect(screen.getByText("Move 1. e4 · Half-move 1 of 2")).toBeVisible();
  const coaching = screen.getByRole("region", { name: "Coaching" });
  expect(coaching).toHaveTextContent("e4 is a mistake");
  expect(coaching).toHaveTextContent("d4 was clearly better.");
  expect(coaching).toHaveTextContent("-0.8");
  // Green for the engine's d4, red for the reply that punishes e4.
  expect(arrowColors()).toEqual([boardTheme.arrowBest, boardTheme.arrowThreat]);
  expect(screen.getByRole("slider", { name: "Game timeline" })).toHaveAttribute("aria-valuenow", "1");
  // A bad move does not hurry the player on: nothing but the explanation is highlighted.
  expect(screen.getByRole("button", { name: "Next move" }).className).not.toMatch(/primary/);
  fireEvent.click(screen.getByRole("button", { name: "Next move" }));
  expect(screen.getByText("Move 1... e5 · Half-move 2 of 2")).toBeVisible();
  expect(arrowColors()).toEqual([]);
  // After the last move the way forward is the closing cards.
  expect(screen.queryByRole("button", { name: "Next move" })).toBeNull();
  expect(screen.getByRole("button", { name: "Finish review →" })).toBeVisible();
});

it("does not count the opponent's errors as the player's key moments", () => {
  mistakeReview("BLACK");
  expect(screen.queryByRole("button", { name: /key moments/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  expect(screen.getByRole("region", { name: "Coaching" })).toHaveTextContent("e4 is a mistake");
  expect(screen.queryByRole("button", { name: /Next key moment/ })).toBeNull();
});

it("names the opening for a book move and what a serious error allows", () => {
  const parsed = parsePgn("1. e4 d5 *");
  const score = (value: number, pv: string[] = []) => ({ perspective: "WHITE" as const, score: { kind: "cp" as const, value, bound: "exact" as const }, depth: 12, pv });
  const game: ReviewGame = { ...parsed, moves: [
    { ...parsed.moves[0], openingName: "King's Pawn Game", analysis: { ...analysis, before: score(30), after: score(25), quality: "normal", cpLoss: 5 } },
    { ...parsed.moves[1], analysis: { ...analysis, before: score(0), after: score(400, ["e4d5"]), bestMoveSan: "e5", pvSan: ["e5"] } },
  ] };
  render(<GameReview game={game} userColor="WHITE" status="ENGINE_COMPLETED" />);
  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  const coaching = screen.getByRole("region", { name: "Coaching" });
  expect(coaching).toHaveTextContent("e4 is excellent");
  expect(coaching).toHaveTextContent("Book move. This is the King's Pawn Game.");
  fireEvent.click(screen.getByRole("button", { name: "Next move" }));
  expect(coaching).toHaveTextContent("d5 is a blunder");
  expect(coaching).toHaveTextContent("This allows exd5 and turns a level position into a losing one. e5 kept the game level.");
});

it("steps through the better line on the board without changing the game", async () => {
  const { piece, unchanged } = mistakeReview();
  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  await piece("e4", "wP");
  fireEvent.click(screen.getByRole("button", { name: "Best" }));
  await piece("d4", "wP"); await piece("e4", null);
  const coaching = screen.getByRole("region", { name: "Coaching" });
  expect(coaching).toHaveTextContent("d4 is best");
  expect(coaching).toHaveTextContent("The pawn goes to d4.");
  expect(screen.getByRole("img", { name: /Game position/ })).toHaveAccessibleName(/move quality best on d4/);
  expect(arrowColors()).toEqual([]);
  const line = screen.getByRole("navigation", { name: "Better line" });
  expect(within(line).getAllByRole("button").map(step => step.textContent)).toEqual(["d4", "d5"]);
  expect(within(line).getByRole("button", { name: "d4" })).toHaveAttribute("aria-current", "step");
  // The arrow keys walk the line, not the game.
  fireEvent.keyDown(document, { key: "ArrowRight" });
  await piece("d5", "bP");
  expect(coaching).toHaveTextContent("The pawn goes to d5.");
  expect(screen.getByRole("button", { name: "Next step" })).toBeDisabled();
  fireEvent.keyDown(document, { key: "ArrowRight" });
  expect(screen.getByText(/Half-move 1 of 2 · Better line, step 2 of 2/)).toBeVisible();
  fireEvent.click(within(line).getByRole("button", { name: "d4" }));
  await piece("d5", null);
  fireEvent.click(screen.getByRole("button", { name: "Previous step" }));
  await piece("d2", "wP"); await piece("e2", "wP");
  expect(coaching).toHaveTextContent("The position before 1. e4.");
  fireEvent.click(screen.getByRole("button", { name: "Resume" }));
  await piece("e4", "wP");
  expect(coaching).toHaveTextContent("e4 is a mistake");
  expect(screen.queryByRole("navigation", { name: "Better line" })).toBeNull();
  // The saved line is also playable from the engine panel, and leaving it by a game move restores the review.
  fireEvent.click(screen.getByRole("tab", { name: "Engine" }));
  fireEvent.click(within(screen.getByRole("navigation", { name: "Engine line" })).getByRole("button", { name: "d5" }));
  await piece("d5", "bP");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByText("Move 1... e5 · Half-move 2 of 2")).toBeVisible();
  await piece("e5", "bP"); await piece("d4", null);
  unchanged();
});

it("explains a move by playing on what follows it, with the coach's words when there are any", async () => {
  const parsed = parsePgn("1. e4 e5 *");
  const coaching = { classification: "mistake" as const, headline: "Check the centre first", explanation: "The d-pawn was the better way to claim space.", lesson: "Compare both centre pawns.", category: "opening.development" as const, model: "fixture", provider: "ANTHROPIC" as const };
  const game: ReviewGame = { ...parsed, moves: parsed.moves.map((move, i) => ({ ...move, analysis: i === 0 ? analysis : null, coaching: i === 0 ? coaching : null })) };
  const { container } = render(<GameReview game={game} userColor="WHITE" status="COMPLETED" />);
  const piece = (square: string, value: string | null) => waitFor(() => expect(container.querySelector(`[data-square="${square}"] [data-piece]`)?.getAttribute("data-piece") ?? null).toBe(value));
  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  const region = screen.getByRole("region", { name: "Coaching" });
  // One sentence first; the full explanation waits for the request.
  expect(region).toHaveTextContent("Check the centre first");
  expect(region).not.toHaveTextContent("The d-pawn was the better way to claim space.");
  expect(screen.getByRole("button", { name: "Explain" }).className).toMatch(/primary/);
  fireEvent.click(screen.getByRole("button", { name: "Explain" }));
  expect(region).toHaveTextContent("Explaining 1. e4");
  expect(region).toHaveTextContent("The pawn goes to e4.");
  expect(region).toHaveTextContent("The d-pawn was the better way to claim space.");
  expect(region).toHaveTextContent("Compare both centre pawns.");
  expect(region).toHaveTextContent("Opening: development");
  const line = screen.getByRole("navigation", { name: "What happens next" });
  expect(within(line).getAllByRole("button").map(step => step.textContent)).toEqual(["e4", "e5", "Nf3"]);
  fireEvent.click(screen.getByRole("button", { name: "Next step" }));
  fireEvent.click(screen.getByRole("button", { name: "Next step" }));
  await piece("f3", "wN");
  expect(region).toHaveTextContent("The knight goes to f3.");
  fireEvent.keyDown(document, { key: "Escape" });
  await piece("f3", null);
  expect(region).toHaveTextContent("e4 is a mistake");
  fireEvent.click(screen.getByRole("button", { name: "Explain" }));
  fireEvent.click(screen.getByRole("button", { name: "Got it" }));
  expect(screen.queryByRole("navigation", { name: "What happens next" })).toBeNull();
  // A move without saved engine moves or coaching has nothing to explain.
  fireEvent.click(screen.getByRole("button", { name: "1. Black e5" }));
  expect(screen.queryByRole("button", { name: "Explain" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Best" })).toBeNull();
});
