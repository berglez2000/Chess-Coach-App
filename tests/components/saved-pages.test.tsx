vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: "test-user" }), requireApiUser: async () => ({ id: "test-user" }) }));
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const { listGames, findGame, openingOverview } = vi.hoisted(() => ({ listGames: vi.fn(), findGame: vi.fn(), openingOverview: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/games/queries", () => ({ listGames, findGame, openingOverview }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
import GamesPage from "@/app/games/page";
import OpeningResultsPage from "@/app/games/openings/page";
import SavedGamePage from "@/app/games/[id]/page";
import Missing from "@/app/games/[id]/not-found";
import Failure from "@/app/games/error";
import Loading from "@/app/games/loading";
afterEach(() => vi.resetAllMocks());
it("offers import from an empty library", async () => {
  listGames.mockResolvedValue([]);
  render(await GamesPage({}));
  expect(screen.getByText(/No saved games/)).toBeVisible();
  expect(screen.getByRole("link", { name: "Import a game" })).toHaveAttribute("href", "/games/new");
});
it("renders summarized games with review links and fallbacks", async () => {
  listGames.mockResolvedValue([{ id: "one", whiteName: null, blackName: "Opponent", result: "*", playedAt: null, openingName: "Italian Game", eco: "C50", openingFamily: "Italian Game", userColor: "BLACK", status: "PENDING" }]);
  render(await GamesPage({}));
  expect(screen.getByRole("link", { name: "White vs. Opponent" })).toHaveAttribute("href", "/games/one");
  expect(screen.getByText(/Date unknown/)).toHaveTextContent("Italian Game");
  expect(screen.getByText("Analysis: pending")).toBeVisible();
});
it("links each game's opening to the games of its family", async () => {
  const game = { id: "one", whiteName: "Me", blackName: "Opponent", result: "1-0", playedAt: "2026-12-01T00:00:00.000Z", userColor: "WHITE", status: "PENDING" };
  listGames.mockResolvedValue([
    { ...game, openingName: "Sicilian Defense: Najdorf Variation", eco: "B90", openingFamily: "Sicilian Defense" },
    { ...game, id: "two", openingName: null, eco: null, openingFamily: null },
  ]);
  render(await GamesPage({}));
  expect(listGames).toHaveBeenCalledWith({}, "test-user", {});
  expect(screen.getByRole("link", { name: "Sicilian Defense: Najdorf Variation" })).toHaveAttribute("href", "/games?family=Sicilian%20Defense");
  expect(screen.getByText("B90")).toBeVisible();
  expect(screen.getByRole("link", { name: "Unknown opening" })).toHaveAttribute("href", "/games?family=Unknown%20opening");
  expect(screen.getByRole("link", { name: /Results by opening/ })).toHaveAttribute("href", "/games/openings");
});
it("lists one opening family with the results in it and a way back", async () => {
  const game = { whiteName: "Me", blackName: "Opponent", playedAt: null, openingName: "Sicilian Defense: Najdorf Variation", eco: "B90", openingFamily: "Sicilian Defense", status: "COMPLETED" };
  listGames.mockResolvedValue([
    { ...game, id: "one", result: "1-0", userColor: "WHITE" }, { ...game, id: "two", result: "1/2-1/2", userColor: "WHITE" },
    { ...game, id: "three", result: "1-0", userColor: "BLACK" }, { ...game, id: "four", result: "*", userColor: "BLACK" },
  ]);
  render(await GamesPage({ searchParams: Promise.resolve({ family: "Sicilian Defense" }) }));
  expect(listGames).toHaveBeenCalledWith({}, "test-user", { family: "Sicilian Defense" });
  expect(screen.getByRole("heading", { name: "Sicilian Defense — 4 games" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Clear filter" })).toHaveAttribute("href", "/games");
  const results = screen.getByLabelText("Your results in Sicilian Defense");
  expect(within(results).getByText("As White").nextElementSibling).toHaveTextContent("1 win, 1 draw, 0 losses");
  expect(within(results).getByText("As Black").nextElementSibling).toHaveTextContent("0 wins, 0 draws, 1 loss");
  // One and a half points from three finished games; the unfinished one does not count.
  expect(within(results).getByText("Score").nextElementSibling).toHaveTextContent("50%");
  expect(screen.getAllByRole("listitem")).toHaveLength(4);
});
it("lists the games without an opening name, and says when a family has no games", async () => {
  listGames.mockResolvedValue([{ id: "one", whiteName: null, blackName: null, result: "*", playedAt: null, openingName: null, eco: null, openingFamily: null, userColor: "WHITE", status: "PENDING" }]);
  const { unmount } = render(await GamesPage({ searchParams: Promise.resolve({ family: "Unknown opening" }) }));
  expect(listGames).toHaveBeenCalledWith({}, "test-user", { family: null });
  expect(screen.getByRole("heading", { name: "Unknown opening — 1 game" })).toBeVisible();
  unmount();
  listGames.mockResolvedValue([]);
  render(await GamesPage({ searchParams: Promise.resolve({ family: ["Foo", "Bar"] }) }));
  expect(listGames).toHaveBeenLastCalledWith({}, "test-user", { family: "Foo" });
  expect(screen.getByRole("heading", { name: "No games in Foo" })).toBeVisible();
  expect(screen.getByRole("link", { name: /Show all your games/ })).toHaveAttribute("href", "/games");
});
it("shows the results in each opening family, with a link to its games", async () => {
  openingOverview.mockResolvedValue([
    { family: "Sicilian Defense", games: 5, white: { wins: 2, draws: 1, losses: 0 }, black: { wins: 0, draws: 0, losses: 1 }, score: 62.5 },
    { family: null, games: 1, white: { wins: 0, draws: 0, losses: 0 }, black: { wins: 0, draws: 0, losses: 0 }, score: null },
  ]);
  const { unmount } = render(await OpeningResultsPage());
  expect(screen.getAllByRole("columnheader").map(header => header.textContent)).toEqual(["Opening", "Games", "As White Wins, draws, losses", "As Black Wins, draws, losses", "Score"]);
  const sicilian = screen.getByRole("row", { name: /Sicilian Defense/ });
  expect(within(sicilian).getByRole("link", { name: "Sicilian Defense" })).toHaveAttribute("href", "/games?family=Sicilian%20Defense");
  expect(within(sicilian).getAllByRole("cell").map(cell => cell.textContent)).toEqual(["5", "+2=1−02 wins, 1 draw, 0 losses", "+0=0−10 wins, 0 draws, 1 loss", "63%"]);
  const unknown = screen.getByRole("row", { name: /Unknown opening/ });
  expect(within(unknown).getByRole("link", { name: "Unknown opening" })).toHaveAttribute("href", "/games?family=Unknown%20opening");
  expect(within(unknown).getAllByRole("cell").map(cell => cell.textContent)).toEqual(["1", "—No finished games", "—No finished games", "—"]);
  unmount();
  openingOverview.mockResolvedValue([]);
  render(await OpeningResultsPage());
  expect(screen.getByText(/No saved games/)).toBeVisible();
});
it("uses not-found for unknown IDs", async () => {
  findGame.mockResolvedValue(null);
  await expect(SavedGamePage({ params: Promise.resolve({ id: "missing" }) })).rejects.toThrow("NOT_FOUND");
  render(<Missing />);
  expect(screen.getByRole("link", { name: "Your games" })).toHaveAttribute("href", "/games");
});
it("shows a safe database error with retry", () => {
  const retry = vi.fn();
  render(<Failure retry={retry} />);
  expect(screen.getByRole("alert")).toHaveTextContent("temporarily unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledOnce();
});
it("announces loading", () => {
  render(<Loading />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading");
});
