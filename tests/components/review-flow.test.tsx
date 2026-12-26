import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GameReview } from "@/components/games/game-review";
import { parsePgn } from "@/lib/pgn/parse";
import type { ReviewGame } from "@/types/saved-game";

// White takes the queen at once: one move of "opening", then a rook endgame in which White slips with 2. Ke2.
const pgn = '[White "Aljaz"]\n[Black "Opponent"]\n[Result "1/2-1/2"]\n[Opening "Test opening"]\n[SetUp "1"]\n[FEN "r3k3/3q4/8/8/8/8/3Q4/R3K3 w - - 0 1"]\n\n1. Qxd7+ Kxd7 2. Ke2 Ke6 1/2-1/2';
const cps = [0, 0, 0, -150, -150];
const evaluation = (value: number) => ({ perspective: "WHITE" as const, score: { kind: "cp" as const, value, bound: "exact" as const }, depth: 12, pv: [] });
const lesson = { classification: "mistake" as const, headline: "The king went the wrong way", explanation: "The king had to stay in front of the rook.", lesson: "Keep the king beside its rook.", category: "endgame.king_activity" as const, model: "fixture", provider: "ANTHROPIC" as const };

function analyzed(coached = true): ReviewGame {
  const game = parsePgn(pgn);
  return { ...game,
    moves: game.moves.map((move, index) => ({ ...move, coaching: coached && move.ply === 3 ? lesson : null, analysis: { before: evaluation(cps[index]), after: evaluation(cps[index + 1]),
      quality: "normal" as const, reason: "cp_loss", cpLoss: 0, bestMoveSan: null, pvSan: [], runId: "run", analyzedAt: "2026-01-01T00:00:00.000Z" } })),
    coaching: coached ? { summary: "A level rook ending slipped away in one move.", strengths: ["You traded queens at the right moment.", "Second strength"], improvements: ["Bring the king towards the rook before it wanders.", "Second improvement"], model: "fixture", provider: "ANTHROPIC" } : null };
}
afterEach(() => { vi.unstubAllGlobals(); });
const cells = (row: RegExp) => within(screen.getByRole("row", { name: row })).getAllByRole("cell").map(cell => cell.textContent);
const halfMove = (ply: number) => expect(screen.getByText(new RegExp(`Half-move ${ply} of 4`))).toBeVisible();

it("opens on a summary with one way into the game, and keeps the place when the summary is reopened", () => {
  render(<GameReview game={analyzed()} userColor="WHITE" status="COMPLETED" />);
  const summary = screen.getByRole("region", { name: "Game summary" });
  expect(summary).toHaveTextContent("A level rook ending slipped away in one move.");
  expect(within(summary).getByRole("slider", { name: "Game timeline" })).toBeVisible();
  expect(within(summary).getByRole("group", { name: "White accuracy" })).toHaveTextContent("Aljaz (you)");
  // The player's own numbers come first.
  expect(cells(/Mistake/)).toEqual(["1", "0"]);
  expect(cells(/Excellent/)).toEqual(["1", "2"]);
  expect(cells(/Opening/)).toEqual(["100.0%", "—"]);
  expect(cells(/Endgame/)[1]).toBe("100.0%");
  expect(Number(cells(/Endgame/)[0].slice(0, -1))).toBeLessThan(90);
  expect(screen.queryByRole("row", { name: /Middlegame/ })).toBeNull();
  // Nothing of the move-by-move review competes with the summary.
  expect(screen.queryByRole("table", { name: "Game moves" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Coaching" })).toBeNull();
  expect(screen.queryByRole("tablist")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  halfMove(1);
  expect(screen.queryByRole("region", { name: "Game summary" })).toBeNull();
  expect(screen.getByRole("region", { name: "Coaching" })).toHaveTextContent("Qxd7+ is excellent");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Back to summary" }));
  expect(screen.getByRole("region", { name: "Game summary" })).toBeVisible();
  halfMove(2);
  fireEvent.click(screen.getByRole("button", { name: "Continue review" }));
  expect(screen.getByRole("button", { name: /^1\. Black Kxd7/ })).toHaveAttribute("aria-current", "step");
  // The summary leads straight to the player's own errors too.
  fireEvent.click(screen.getByRole("button", { name: "Back to summary" }));
  fireEvent.click(screen.getByRole("button", { name: "Review key moments (1)" }));
  expect(screen.getByRole("region", { name: "Coaching" })).toHaveTextContent("Ke2 is a mistake");
});

it("summarizes an engine-only review in its own words and skips the summary for a linked move", () => {
  const { unmount } = render(<GameReview game={analyzed(false)} userColor="WHITE" status="ENGINE_COMPLETED" />);
  expect(screen.getByRole("region", { name: "Game summary" })).toHaveTextContent("Draw. 1 key moment in your play.");
  unmount();
  const game = parsePgn(pgn);
  const pending = render(<GameReview game={game} userColor="WHITE" status="PENDING" />);
  const summary = screen.getByRole("region", { name: "Game summary" });
  expect(summary).toHaveTextContent("This game has not been analyzed yet.");
  expect(within(summary).queryByRole("table")).toBeNull();
  expect(screen.queryByRole("button", { name: "Skip to takeaways" })).toBeNull();
  expect(screen.getByRole("button", { name: "Start review" })).toBeEnabled();
  pending.unmount();
  render(<GameReview game={analyzed()} userColor="WHITE" status="COMPLETED" initialPly={3} />);
  expect(screen.queryByRole("region", { name: "Game summary" })).toBeNull();
  expect(screen.getByRole("region", { name: "Coaching" })).toHaveTextContent("Ke2 is a mistake");
});

it("closes the review with a card for each phase and the coach's takeaways", () => {
  render(<GameReview game={analyzed()} userColor="WHITE" status="COMPLETED" practiceHref="/puzzles?game=game-1" />);
  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  fireEvent.click(screen.getByRole("button", { name: "End" }));
  fireEvent.click(screen.getByRole("button", { name: "Finish review →" }));
  const closing = screen.getByRole("region", { name: "Review takeaways" });
  expect(screen.queryByRole("table", { name: "Game moves" })).toBeNull();
  expect(within(closing).getAllByRole("article").map(card => card.querySelector("h3")!.textContent)).toEqual(["Opening", "Endgame", "A strength to keep", "Next time you play"]);
  const opening = within(closing).getByRole("article", { name: "Opening" });
  expect(opening).toHaveTextContent("Move 1");
  expect(opening).toHaveTextContent("100.0%");
  // The game starts from a set-up position, so it has no opening; the name in its header is not used.
  expect(opening).toHaveTextContent("Unknown opening");
  expect(opening).not.toHaveTextContent("Test opening");
  expect(opening).toHaveTextContent("No slips from you here.");
  const endgame = within(closing).getByRole("article", { name: "Endgame" });
  expect(endgame).toHaveTextContent("Moves 1–2");
  expect(endgame).toHaveTextContent("1 mistake from you.");
  expect(endgame).toHaveTextContent("Lesson from 2. Ke2");
  expect(endgame).toHaveTextContent("Keep the king beside its rook.");
  // One strength and one thing to work on; the rest waits in the full review.
  expect(closing).toHaveTextContent("You traded queens at the right moment.");
  expect(closing).toHaveTextContent("Bring the king towards the rook before it wanders.");
  expect(closing).not.toHaveTextContent("Second");
  expect(screen.getByRole("link", { name: "Practice your key moments" })).toHaveAttribute("href", "/puzzles?game=game-1");
  // A slip named on a card opens on the board.
  fireEvent.click(within(endgame).getByRole("button", { name: "2. Ke2 — mistake" }));
  halfMove(3);
  expect(screen.getByRole("region", { name: "Coaching" })).toHaveTextContent("The king went the wrong way");
});

it("walks from the summary through the game to the closing cards with the arrow keys", () => {
  render(<GameReview game={analyzed(false)} userColor="BLACK" status="ENGINE_COMPLETED" />);
  // Without coaching or puzzles the review ends where the next game is chosen.
  fireEvent.click(screen.getByRole("button", { name: "Skip to takeaways" }));
  expect(screen.getByRole("link", { name: "Your games" })).toHaveAttribute("href", "/games");
  expect(screen.getByRole("region", { name: "Review takeaways" })).not.toHaveTextContent("A strength to keep");
  fireEvent.click(screen.getByRole("button", { name: "Game summary" }));
  fireEvent.keyDown(document, { key: "ArrowLeft" });
  expect(screen.getByRole("region", { name: "Game summary" })).toBeVisible();
  for (const ply of [1, 2, 3, 4]) { fireEvent.keyDown(document, { key: "ArrowRight" }); halfMove(ply); }
  expect(screen.getByRole("table", { name: "Game moves" })).toBeVisible();
  fireEvent.keyDown(document, { key: "ArrowRight" });
  expect(screen.getByRole("region", { name: "Review takeaways" })).toBeVisible();
  fireEvent.keyDown(document, { key: "ArrowRight" });
  expect(screen.getByRole("region", { name: "Review takeaways" })).toBeVisible();
  fireEvent.keyDown(document, { key: "ArrowLeft" });
  expect(screen.getByRole("button", { name: /^2\. Black Ke6/ })).toHaveAttribute("aria-current", "step");
  fireEvent.keyDown(document, { key: "ArrowRight" });
  fireEvent.click(screen.getByRole("button", { name: "← Back to the moves" }));
  halfMove(4);
});

it("keeps the summary and the phase cards beside the board on a very wide screen, never twice", () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }));
  render(<GameReview game={analyzed()} userColor="WHITE" status="COMPLETED" />);
  const regions = (name: string) => screen.queryAllByRole("region", { name });
  // Opening screen: the summary leads in the panel, the phase cards wait beside the board without their closing actions.
  expect(regions("Game summary")).toHaveLength(1);
  expect(regions("Review takeaways")).toHaveLength(1);
  expect(regions("Review takeaways")[0]).toHaveTextContent("Phase by phase");
  expect(screen.queryByRole("link", { name: "Your games" })).toBeNull();
  // Move by move both are docked: the summary without its graph or actions.
  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  expect(regions("Game summary")).toHaveLength(1);
  expect(regions("Review takeaways")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: /review$/ })).toBeNull();
  expect(screen.getAllByRole("slider", { name: "Game timeline" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "End" }));
  fireEvent.click(screen.getByRole("button", { name: "Finish review →" }));
  expect(regions("Review takeaways")).toHaveLength(1);
  expect(regions("Review takeaways")[0]).toHaveTextContent("Review complete");
  expect(regions("Game summary")).toHaveLength(1);
});

it("calls the first panel Review, not Coaching, when AI coaching is off and the game has none", () => {
  const { unmount } = render(<GameReview game={analyzed(false)} userColor="WHITE" status="COMPLETED" initialPly={3} aiCoaching={false} />);
  expect(screen.getByRole("tab", { name: "Review" })).toHaveAttribute("aria-selected", "true");
  expect(screen.queryByRole("tab", { name: "Coaching" })).toBeNull();
  expect(screen.getByRole("region", { name: "Review" })).toHaveTextContent("Ke2 is a mistake");
  unmount();
  // Coaching saved before the switch was turned off stays visible under its own name.
  render(<GameReview game={analyzed()} userColor="WHITE" status="COMPLETED" initialPly={3} aiCoaching={false} />);
  expect(screen.getByRole("tab", { name: "Coaching" })).toBeVisible();
  expect(screen.getByRole("region", { name: "Coaching" })).toHaveTextContent("The king went the wrong way");
});
