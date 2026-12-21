import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GameReview } from "@/components/games/game-review";
import { PlayWorkspace } from "@/components/play/workspace";
import { parsePgn } from "@/lib/pgn/parse";

afterEach(() => vi.unstubAllGlobals());

const player = (color: "White" | "Black") => within(screen.getByRole("group", { name: `${color} player` }));
const captures = (color: "White" | "Black") => player(color).queryByRole("img", { name: /captured/ });
const pieces = (color: "White" | "Black") => [...captures(color)!.querySelectorAll("img")].map(image => image.getAttribute("src"));

it("shows each player's captures and the material lead at the selected move", () => {
  // Black's queen takes two pawns and is lost.
  render(<GameReview game={parsePgn("1. e4 d5 2. exd5 Qxd5 3. Nc3 Qxg2 4. Bxg2 *")} userColor="WHITE" status="PENDING" />);
  expect(captures("White")).toBeNull();
  expect(captures("Black")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  fireEvent.click(screen.getByRole("button", { name: "2. White exd5" }));
  expect(captures("White")).toHaveAccessibleName("White captured 1 pawn · ahead by 1 point");
  expect(captures("White")).toHaveTextContent("+1");
  expect(captures("Black")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "End" }));
  expect(captures("White")).toHaveAccessibleName("White captured 1 pawn, 1 queen · ahead by 8 points");
  expect(pieces("White")).toEqual(["/images/bp.png", "/images/bq.png"]);
  expect(captures("Black")).toHaveAccessibleName("Black captured 2 pawns");
  expect(pieces("Black")).toEqual(["/images/wp.png", "/images/wp.png"]);
  expect(captures("Black")).not.toHaveTextContent("+");

  // Exploring carries on from the game's captures.
  fireEvent.click(screen.getByRole("button", { name: "Explore position" }));
  expect(captures("White")).toHaveAccessibleName("White captured 1 pawn, 1 queen · ahead by 8 points");
  fireEvent.change(screen.getByLabelText("Move coordinates"), { target: { value: "c8h3" } });
  fireEvent.click(screen.getByRole("button", { name: "Play move" }));
  fireEvent.change(screen.getByLabelText("Move coordinates"), { target: { value: "g2h3" } });
  fireEvent.click(screen.getByRole("button", { name: "Play move" }));
  expect(captures("White")).toHaveAccessibleName("White captured 1 pawn, 1 bishop, 1 queen · ahead by 11 points");

  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  expect(captures("White")).toBeNull();
});

it("counts captures while playing the engine, from the game's starting position", async () => {
  const start = "7k/8/8/8/8/8/r7/KR6 w - - 0 1";
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ fen: "7k/8/8/8/8/8/K7/1R6 b - - 0 1", move: "h8g8" })));
  render(<PlayWorkspace />);
  expect(player("White").getByText("You · White")).toBeVisible();
  expect(player("Black").getByText("Stockfish · Black")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Starting FEN"), { target: { value: start } });
  fireEvent.click(screen.getByRole("button", { name: "Start game" }));
  // Pieces missing from the starting position are not captures.
  expect(captures("White")).toBeNull();
  expect(captures("Black")).toBeNull();
  fireEvent.change(screen.getByLabelText("Move coordinates"), { target: { value: "a1a2" } });
  fireEvent.click(screen.getByRole("button", { name: "Play move" }));
  expect(captures("White")).toHaveAccessibleName("White captured 1 rook · ahead by 5 points");
  await waitFor(() => expect(screen.getByLabelText("Game moves")).toHaveTextContent("Kg8"));
  expect(pieces("White")).toEqual(["/images/br.png"]);
  expect(captures("Black")).toBeNull();
});
