import { act, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { Chess } from "chess.js";
import { describe, expect, it, vi } from "vitest";
import { GameReview } from "@/components/games/game-review";
import { parsePgn } from "@/lib/pgn/parse";
import { openingNamesByPly } from "@/lib/openings/classify";

const pgn = '[White "Aljaz"]\n[Black "Opponent"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 1-0';

async function expectBoard(fen: string) {
  const board = screen.getByRole("img", { name: /Game position/ });
  const pieces = new Map<string, string>(new Chess(fen).board().flat().filter((piece) => piece !== null)
    .map((piece) => [piece.square, `${piece.color}${piece.type.toUpperCase()}`]));
  expect(board.querySelectorAll("[data-square]")).toHaveLength(64);
  await waitFor(() => { for (const square of board.querySelectorAll("[data-square]")) {
    const piece = square.querySelector("[data-piece]");
    expect(piece?.getAttribute("data-piece") ?? null).toBe(pieces.get(square.getAttribute("data-square")!) ?? null);
  } });
}

describe("Game replay", () => {
  it.each(["WHITE", "BLACK"] as const)("replays the whole game forwards/backwards with %s orientation", async (color) => {
    const game = parsePgn(pgn);
    render(<GameReview game={game} userColor={color} status="ENGINE_COMPLETED" />);
    await expectBoard(game.initialFen);
    const board = screen.getByRole("img", { name: /Game position/ });
    expect(board.querySelector("[data-square]")).toHaveAttribute("data-square", color === "WHITE" ? "a8" : "h1");
    // The review opens on its summary; the move controls arrive with the first move.
    expect(screen.queryByRole("navigation", { name: "Move navigation" })).toBeNull();
    for (const move of game.moves) {
      fireEvent.click(screen.getByRole("button", { name: move.ply === 1 ? "Start review" : "Next" }));
      await expectBoard(move.fenAfter);
      expect(screen.getByRole("button", { name: `${move.moveNumber}. ${move.color === "WHITE" ? "White" : "Black"} ${move.san}` })).toHaveAttribute("aria-current", "step");
    }
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "End" })).toBeDisabled();
    for (const move of [...game.moves].reverse()) {
      fireEvent.click(screen.getByRole("button", { name: "Previous" }));
      await expectBoard(move.fenBefore);
    }
    expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.getByText("Initial position · Half-move 0 of 10")).toBeVisible();
  }, 15000);

  it("selects resulting positions directly and supports Start/End", async () => {
    const game = parsePgn(pgn);
    render(<GameReview game={game} userColor="WHITE" status="ENGINE_COMPLETED" />);
    fireEvent.click(screen.getByRole("button", { name: "Start review" }));
    fireEvent.click(screen.getByRole("button", { name: "5. White O-O" }));
    await expectBoard(game.moves[8].fenAfter);
    expect(screen.getByText("Move 5. O-O · Half-move 9 of 10")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "End" }));
    await expectBoard(game.finalPosition.fen);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await expectBoard(game.initialFen);
    expect(screen.getByRole("table", { name: "Game moves" }).querySelector('[aria-current="step"]')).toBeNull();
  });

  it("replays a Black-to-move FEN without shifting move numbers or columns", async () => {
    const game = parsePgn('[SetUp "1"]\n[FEN "7k/8/8/8/8/8/8/KR6 b - - 0 23"]\n23... Kh7 24. Rb2 Kh6 *');
    render(<GameReview game={game} userColor="BLACK" status="ENGINE_COMPLETED" />);
    await expectBoard(game.initialFen);
    fireEvent.click(screen.getByRole("button", { name: "Start review" }));
    const firstRow = screen.getByRole("row", { name: /23\./ });
    expect(within(firstRow).getAllByRole("cell")[0]).toHaveTextContent("—");
    fireEvent.click(screen.getByRole("button", { name: "23. Black Kh7" }));
    await expectBoard(game.moves[0].fenAfter);
    expect(screen.getByText("Move 23... Kh7 · Half-move 1 of 3")).toBeVisible();
  });

  it("shows available metadata and fallback player names", () => {
    render(<GameReview game={parsePgn('[Date "2026.09.21"]\n[Opening "Test opening"]\n[ECO "A00"]\n[TimeControl "600+5"]\n1. e4 *')} userColor="WHITE" status="PENDING" />);
    expect(screen.getByRole("heading", { name: "White vs. Black" })).toBeVisible();
    // Details stay out of the way until asked for.
    expect(screen.getByText("2026-09-21")).not.toBeVisible();
    fireEvent.click(screen.getByText("Game info"));
    expect(screen.getByText("2026-09-21")).toBeVisible();
    // The opening is ours, named from the move played; the header's name is not shown anywhere.
    expect(screen.getByText("King's Pawn Game (B00)")).toBeVisible();
    expect(screen.queryByText(/Test opening/)).toBeNull();
    expect(screen.getByRole("link", { name: "All my games in this opening" })).toHaveAttribute("href", "/games?family=King's%20Pawn%20Game");
    expect(screen.getByText("10 min + 5 sec")).toBeVisible();
  });
});

describe("Flip board", () => {
  it("toggles orientation without changing selected ply", () => {
    const game = parsePgn(pgn);
    render(<GameReview game={game} userColor="WHITE" status="ENGINE_COMPLETED" />);
    const board = screen.getByRole("img", { name: /Game position/ });
    expect(board).toHaveAccessibleName(/White at the bottom/);
    // advance one ply
    fireEvent.click(screen.getByRole("button", { name: "Start review" }));
    expect(screen.getByText(/Half-move 1 of/)).toBeVisible();
    // flip
    fireEvent.click(screen.getByRole("button", { name: "Flip board" }));
    expect(board).toHaveAccessibleName(/Black at the bottom/);
    // ply unchanged
    expect(screen.getByText(/Half-move 1 of/)).toBeVisible();
    // flip back
    fireEvent.click(screen.getByRole("button", { name: "Flip board" }));
    expect(board).toHaveAccessibleName(/White at the bottom/);
  });

  it("flip button aria-pressed reflects state", () => {
    const game = parsePgn(pgn);
    render(<GameReview game={game} userColor="WHITE" status="ENGINE_COMPLETED" />);
    fireEvent.click(screen.getByRole("button", { name: "Start review" }));
    const btn = screen.getByRole("button", { name: "Flip board" });
    expect(btn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(btn);
    expect(btn).toHaveAttribute("aria-pressed", "true");
  });

  it("Black userColor flips to White at bottom", () => {
    const game = parsePgn(pgn);
    render(<GameReview game={game} userColor="BLACK" status="ENGINE_COMPLETED" />);
    const board = screen.getByRole("img", { name: /Game position/ });
    expect(board).toHaveAccessibleName(/Black at the bottom/);
    fireEvent.click(screen.getByRole("button", { name: "Start review" }));
    fireEvent.click(screen.getByRole("button", { name: "Flip board" }));
    expect(board).toHaveAccessibleName(/White at the bottom/);
  });
});

describe("Keyboard navigation", () => {
  it("ArrowRight advances ply and ArrowLeft retreats", () => {
    const game = parsePgn(pgn);
    render(<GameReview game={game} userColor="WHITE" status="ENGINE_COMPLETED" />);
    expect(screen.getByText(/Half-move 0 of/)).toBeVisible();
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(screen.getByText(/Half-move 1 of/)).toBeVisible();
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(screen.getByText(/Half-move 2 of/)).toBeVisible();
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    expect(screen.getByText(/Half-move 1 of/)).toBeVisible();
  });

  it("does not go below 0 or above total", () => {
    const game = parsePgn(pgn);
    render(<GameReview game={game} userColor="WHITE" status="ENGINE_COMPLETED" />);
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    expect(screen.getByText(/Half-move 0 of/)).toBeVisible();
    for (let i = 0; i < game.moves.length + 2; i++) {
      fireEvent.keyDown(document, { key: "ArrowRight" });
    }
    expect(screen.getByText(new RegExp(`Half-move ${game.moves.length} of`))).toBeVisible();
  });

  it("ignores arrow keys when an input is focused", () => {
    const game = parsePgn(pgn);
    const { container } = render(
      <>
        <input data-testid="text-field" />
        <GameReview game={game} userColor="WHITE" status="ENGINE_COMPLETED" />
      </>
    );
    const input = container.querySelector("input[data-testid='text-field']") as HTMLInputElement;
    input.focus();
    fireEvent.keyDown(input, { key: "ArrowRight" });
    expect(screen.getByText(/Half-move 0 of/)).toBeVisible();
  });

  it("scrolls the move list, not the page, to the selected move", () => {
    render(<GameReview game={parsePgn(pgn)} userColor="WHITE" status="ENGINE_COMPLETED" />);
    fireEvent.click(screen.getByRole("button", { name: "Start review" }));
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    const rect = (top: number, bottom: number) => () => ({ top, bottom }) as DOMRect;
    const list = screen.getByRole("table", { name: "Game moves" }).parentElement!;
    list.getBoundingClientRect = rect(100, 300);
    const below = screen.getByRole("button", { name: "1. White e4" });
    below.getBoundingClientRect = rect(340, 380);
    below.scrollIntoView = () => { throw new Error("scrollIntoView also scrolls the page"); };
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(list.scrollTop).toBe(80);
    below.getBoundingClientRect = rect(60, 100);
    screen.getByRole("button", { name: "1. Black e5" }).getBoundingClientRect = rect(150, 190);
    fireEvent.keyDown(document, { key: "ArrowRight" });
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    expect(list.scrollTop).toBe(40);
  });
});

it("shows supplied player ratings and clocks, follows replay and hides missing clock samples", () => {
  const game = parsePgn('[White "Aljaz"]\n[Black "Opponent"]\n[WhiteElo "1719"]\n1. e4 {[%clk 0:09:58]} e5 {[%clk 0:09:55]} 2. Nf3 *');
  render(<GameReview game={game} userColor="WHITE" status="PENDING" />);
  expect(screen.getByText("(1719)")).toBeVisible();
  expect(screen.queryByLabelText("Aljaz clock")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  expect(screen.getByLabelText("Aljaz clock")).toHaveTextContent("9:58");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByLabelText("Opponent clock")).toHaveTextContent("9:55");
  fireEvent.click(screen.getByRole("button", { name: "Flip board" }));
  expect(screen.getByLabelText("Aljaz clock")).toHaveTextContent("9:58");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.queryByLabelText("Aljaz clock")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  expect(screen.queryByLabelText("Opponent clock")).toBeNull();
});

it("switches review tabs by keyboard without advancing replay", () => {
  render(<GameReview game={parsePgn("1. e4 e5 *")} userColor="WHITE" status="PENDING" />);
  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  const coaching = screen.getByRole("tab", { name: "Coaching" });
  expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Coaching");
  fireEvent.keyDown(coaching, { key: "ArrowRight" });
  expect(screen.getByRole("tab", { name: "Engine" })).toHaveFocus();
  expect(screen.getByRole("tab", { name: "Engine" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByText(/Half-move 1 of/)).toBeVisible();
  expect(screen.getByRole("region", { name: "Engine analysis" })).toBeVisible();
  expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Engine");
  // The moves stay beside either panel.
  expect(screen.getByRole("table", { name: "Game moves" })).toBeVisible();
  fireEvent.keyDown(screen.getByRole("tab", { name: "Engine" }), { key: "ArrowRight" });
  expect(coaching).toHaveFocus();
});

it("shows both players' accuracy once every move is analyzed", () => {
  const game = parsePgn(pgn);
  // White-perspective centipawns of each position: Black gives up ground on moves 2 and 4.
  const cps = [20, 20, 20, 20, 150, 150, 150, 150, 400, 400, 400];
  const evaluation = (value: number) => ({ perspective: "WHITE" as const, score: { kind: "cp" as const, value, bound: "exact" as const }, depth: 12, pv: [] });
  const analyzed = { ...game, moves: game.moves.map((move, index) => ({ ...move, analysis: { before: evaluation(cps[index]), after: evaluation(cps[index + 1]),
    quality: "normal" as const, reason: "cp_loss", cpLoss: 0, bestMoveSan: null, pvSan: [], runId: "run", analyzedAt: "2026-01-01T00:00:00.000Z" } })) };
  const { unmount } = render(<GameReview game={analyzed} userColor="WHITE" status="ENGINE_COMPLETED" />);
  const white = screen.getByRole("group", { name: "White accuracy" });
  expect(white).toHaveTextContent("Aljaz (you)");
  expect(white).toHaveTextContent("100.0%");
  const black = screen.getByRole("group", { name: "Black accuracy" });
  expect(black).toHaveTextContent("Opponent");
  expect(black).not.toHaveTextContent("(you)");
  expect(Number(within(black).getByText(/%$/).textContent!.slice(0, -1))).toBeLessThan(90);
  expect(screen.getByText("100.0% accuracy")).toBeVisible();
  fireEvent.click(screen.getByText("Game info"));
  expect(screen.getByText(/^White 100\.0% · Black \d+\.\d%$/)).toBeVisible();
  unmount();
  // A partly analyzed game would rate only the moves reached so far, so it shows no accuracy.
  render(<GameReview game={{ ...analyzed, moves: analyzed.moves.map((move, index) => index < 9 ? move : { ...move, analysis: null }) }} userColor="WHITE" status="ENGINE_RUNNING" />);
  expect(screen.queryByRole("group", { name: "White accuracy" })).toBeNull();
  expect(screen.queryByText("Accuracy")).toBeNull();
  expect(screen.queryByText(/% accuracy$/)).toBeNull();
});

it("plays through the game on its own and stops for any manual step", () => {
  vi.useFakeTimers();
  try {
    render(<GameReview game={parsePgn("1. e4 e5 2. Nf3 *")} userColor="WHITE" status="PENDING" />);
    fireEvent.click(screen.getByRole("button", { name: "Start review" }));
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    const toggle = screen.getByRole("button", { name: "Play moves" });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    act(() => vi.advanceTimersByTime(1200));
    expect(screen.getByText(/Half-move 1 of 3/)).toBeVisible();
    act(() => vi.advanceTimersByTime(1200));
    expect(screen.getByText(/Half-move 2 of 3/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByText(/Half-move 1 of 3/)).toBeVisible();
    // It stops by itself at the end, and starts over from there.
    fireEvent.click(toggle);
    act(() => vi.advanceTimersByTime(1200)); act(() => vi.advanceTimersByTime(1200));
    expect(screen.getByText(/Half-move 3 of 3/)).toBeVisible();
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    expect(screen.getByText(/Half-move 0 of 3/)).toBeVisible();
    act(() => vi.advanceTimersByTime(1200));
    expect(screen.getByText(/Half-move 1 of 3/)).toBeVisible();
  } finally { vi.useRealTimers(); }
});

it("jumps to a move from the evaluation graph, which appears once there is analysis", () => {
  const game = parsePgn(pgn);
  const { unmount } = render(<GameReview game={game} userColor="WHITE" status="PENDING" />);
  expect(screen.queryByRole("slider", { name: "Game timeline" })).toBeNull();
  unmount();
  const evaluation = (value: number) => ({ perspective: "WHITE" as const, score: { kind: "cp" as const, value, bound: "exact" as const }, depth: 12, pv: [] });
  // Black's fourth move (ply 8) throws the game away.
  const analyzed = { ...game, moves: game.moves.map((move, index) => ({ ...move, analysis: { before: evaluation(index < 8 ? 20 : 600), after: evaluation(index < 7 ? 20 : 600),
    quality: "normal" as const, reason: "cp_loss", cpLoss: 0, bestMoveSan: null, pvSan: [], runId: "run", analyzedAt: "2026-01-01T00:00:00.000Z" } })) };
  render(<GameReview game={analyzed} userColor="WHITE" status="ENGINE_COMPLETED" />);
  // The summary shows the graph first; the same graph then stays under the move list.
  const timeline = () => { const graph = screen.getByRole("slider", { name: "Game timeline" }); graph.getBoundingClientRect = () => ({ left: 100, width: 500 }) as DOMRect; return graph; };
  expect(timeline()).toHaveAttribute("aria-valuemax", "10");
  expect(timeline()).toHaveAttribute("aria-valuetext", "Initial position");
  fireEvent.pointerDown(timeline(), { clientX: 100 + 500 * 0.8, pointerId: 1 });
  expect(screen.getByText("Move 4... Nf6 · Half-move 8 of 10")).toBeVisible();
  const graph = timeline();
  expect(graph).toHaveAttribute("aria-valuetext", "Move 4… Nf6");
  expect(screen.getByRole("button", { name: "4. Black Nf6 — blunder" })).toHaveAttribute("aria-current", "step");
  // Only errors get a dot, and the opponent's blunder is not one of the player's key moments.
  expect(graph.querySelectorAll("span.rounded-full")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: /key moment/ })).toBeNull();
  fireEvent.pointerDown(graph, { clientX: 5000, pointerId: 1 });
  expect(screen.getByText(/Half-move 10 of 10/)).toBeVisible();
});

it("names the opening as far as the selected move has taken it", () => {
  const parsed = parsePgn("1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. h4 h5 *");
  // A saved game carries the name of each position the opening book knows.
  const names = openingNamesByPly(parsed.initialFen, parsed.moves.map(move => move.fenAfter));
  const game = { ...parsed, moves: parsed.moves.map((move, index) => names[index] ? { ...move, openingName: names[index].name } : move) };
  render(<GameReview game={game} userColor="WHITE" status="PENDING" />);
  const opening = () => screen.getByTitle("All my games in this opening");
  const step = (plies: number) => { for (let ply = 0; ply < plies; ply++) fireEvent.keyDown(document, { key: "ArrowRight" }); };
  // Before the first move: the name the whole game ended up with.
  expect(opening()).toHaveTextContent("Sicilian Defense: Najdorf Variation");
  expect(opening()).toHaveAttribute("href", "/games?family=Sicilian%20Defense");
  step(1);
  expect(opening()).toHaveTextContent("King's Pawn Game");
  expect(opening()).toHaveAttribute("href", "/games?family=King's%20Pawn%20Game");
  step(1);
  expect(opening()).toHaveTextContent(/^Sicilian Defense$/);
  // 4. Nxd4 is a position without a name of its own: the last name stays.
  step(5);
  expect(screen.getByText(/Half-move 7 of 12/)).toBeVisible();
  expect(opening()).toHaveTextContent(/^Sicilian Defense$/);
  step(3);
  expect(opening()).toHaveTextContent("Sicilian Defense: Najdorf Variation");
  // Out of the book, the game keeps its name.
  step(2);
  expect(screen.getByText(/Half-move 12 of 12/)).toBeVisible();
  expect(opening()).toHaveTextContent("Sicilian Defense: Najdorf Variation");
});
