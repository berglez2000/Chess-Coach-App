import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { GameReview } from "@/components/games/game-review";
import { parsePgn } from "@/lib/pgn/parse";
import type { ReviewGame } from "@/types/saved-game";

const record = (wins: number, draws: number, losses: number) => ({ wins, draws, losses });
/** An Italian game whose 4. d3 is new to White, and whose 5…h6 is new from Black after a transposition. */
function game(): ReviewGame {
  const parsed = parsePgn("1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. d3 Nf6 5. O-O h6 *");
  return { ...parsed, moves: parsed.moves.map(move => ({ ...move,
    ...(move.ply === 7 ? { history: { games: 6, moves: [
      { san: "c3", games: 2, record: record(1, 0, 1), gameId: "latest-c3", ply: 7 }, { san: "d4", games: 2, record: record(0, 0, 0), gameId: "latest-d4", ply: 7 },
      { san: "Nc3", games: 1, record: record(0, 1, 0), gameId: "latest-nc3", ply: 9 }, { san: "b4", games: 1, record: record(1, 0, 0), gameId: "latest-b4", ply: 7 },
    ] } } : {}),
    ...(move.ply === 10 ? { history: { games: 1, moves: [{ san: "d6", games: 1, record: record(1, 0, 0), gameId: "latest-d6", ply: 10 }] } } : {}),
  })) };
}
const open = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));

it("tells the player what their other games played where their own move is new", () => {
  render(<GameReview game={game()} userColor="WHITE" status="PENDING" initialPly={6} />);
  const coach = screen.getByRole("region", { name: "Coaching" });
  // A move the other games played too is passed in silence.
  expect(coach).not.toHaveTextContent("other game");
  open(/^4\. White d3/);
  expect(coach).toHaveTextContent("New for youYou have had this position in 6 other games and played:");
  const rows = within(coach).getAllByRole("listitem");
  expect(rows.map(row => row.textContent)).toEqual(["4. c32 games+1=0−11 win, 0 draws, 1 loss", "4. d42 games—No finished games", "4. Nc31 game+0=1−00 wins, 1 draw, 0 losses"]);
  expect(coach).toHaveTextContent("and 1 other move");
  // Each move leads to the latest game it was played in, at that move.
  expect(within(rows[0]).getByRole("link", { name: "4. c3" })).toHaveAttribute("href", "/games/latest-c3?ply=7");
  expect(within(rows[2]).getByRole("link", { name: "4. Nc3" })).toHaveAttribute("href", "/games/latest-nc3?ply=9");
});

it("words an opponent's new move from the player's side", () => {
  render(<GameReview game={game()} userColor="WHITE" status="PENDING" initialPly={10} />);
  const coach = screen.getByRole("region", { name: "Coaching" });
  expect(coach).toHaveTextContent("New from your opponentYou have faced this position in 1 other game, where your opponent played:");
  expect(within(coach).getByRole("link", { name: "5… d6" })).toHaveAttribute("href", "/games/latest-d6?ply=10");
  expect(coach).not.toHaveTextContent("other move");
});

it("names the first new move on the closing card of its phase and leads back to it", () => {
  render(<GameReview game={game()} userColor="WHITE" status="PENDING" initialPly={10} />);
  open(/Finish review/);
  const opening = screen.getByRole("article", { name: "Opening" });
  expect(opening).toHaveTextContent("Your other games went the same way until 4. d3, a new move from you.");
  fireEvent.click(within(opening).getByRole("button", { name: "4. d3" }));
  expect(screen.getByRole("region", { name: "Coaching" })).toHaveTextContent("New for you");
});
