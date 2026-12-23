import { fireEvent, render, screen, waitFor, act, within } from "@testing-library/react";
import { Chess, DEFAULT_POSITION } from "chess.js";
import { afterEach, expect, it, vi } from "vitest";
import { PositionAnalysisPanel, type CandidateBoard } from "@/components/analysis/position-panel";
import { AnalysisWorkspace } from "@/components/analysis/workspace";
import { GameReview } from "@/components/games/game-review";
import { OpeningEditor } from "@/components/openings/editor";
import { OpeningPractice } from "@/components/openings/practice";
import { EMPTY_OPENING } from "@/lib/openings/content";
import { parsePgn } from "@/lib/pgn/parse";
import { positionResult } from "@/lib/position-analysis/contract";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
afterEach(() => vi.unstubAllGlobals());
const initial = { startFen: DEFAULT_POSITION, moves: [] };
function result(fen = DEFAULT_POSITION, move = "e2e4", score = 32) {
  return positionResult(fen, { perspective: new Chess(fen).turn() === "w" ? "WHITE" : "BLACK", bestMove: move,
    evaluation: { depth: 12, score: { kind: "cp", value: score, bound: "exact" }, pv: [move] } });
}
function stream() {
  let output!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(controller) { output = controller; } });
  return { response: new Response(body), send(event: unknown) { output.enqueue(new TextEncoder().encode(JSON.stringify(event) + "\n")); }, close() { output.close(); } };
}
function play(uci: string) { fireEvent.change(screen.getByLabelText("Move coordinates"), { target: { value: uci } }); fireEvent.click(screen.getByRole("button", { name: "Play move" })); }
it("is opt-in, renders streamed partial depth/score, applies a candidate, and stops the search", async () => {
  const source = stream(); let signal!: AbortSignal; const onPlay = vi.fn();
  const fetcher = vi.fn(async (_url, options) => { signal = options.signal; return source.response; }); vi.stubGlobal("fetch", fetcher);
  render(<PositionAnalysisPanel position={initial} onPlay={onPlay} />);
  expect(fetcher).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole("button", { name: "Analyze position" }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  await act(async () => source.send({ type: "progress", result: result() }));
  expect(screen.getByLabelText("Analysis status")).toHaveTextContent("Depth 12 · Partial results"); expect(screen.getByText("+0.32")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Try e4" })); expect(onPlay).toHaveBeenCalledWith(["e2e4"]);
  fireEvent.click(screen.getByRole("button", { name: "Stop analysis" })); expect(signal.aborted).toBe(true);
  expect(screen.getByLabelText("Analysis status")).toHaveTextContent("Analysis stopped");
});
it("clears obsolete results immediately and ignores a superseded response", async () => {
  let resolveOld!: (response: Response) => void; let oldSignal!: AbortSignal;
  const fetcher = vi.fn().mockImplementationOnce((_url, options) => { oldSignal = options.signal; return new Promise<Response>(resolve => { resolveOld = resolve; }); });
  const board = new Chess(); board.move("e4");
  const next = new Response(JSON.stringify({ type: "complete", result: result(board.fen(), "e7e5", 80) }) + "\n"); fetcher.mockResolvedValueOnce(next); vi.stubGlobal("fetch", fetcher);
  const { rerender } = render(<PositionAnalysisPanel position={initial} />); fireEvent.click(screen.getByRole("button", { name: "Analyze position" }));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  rerender(<PositionAnalysisPanel position={{ ...initial, moves: ["e2e4"] }} />); expect(oldSignal.aborted).toBe(true);
  await act(async () => resolveOld(new Response(JSON.stringify({ type: "complete", result: result() }) + "\n")));
  expect(screen.queryByText("+0.32")).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByText("-0.80")).toBeVisible()); expect(fetcher).toHaveBeenCalledTimes(2);
});
it("preserves partial results on engine interruption and supports explicit retry with a different budget", async () => {
  const first = new Response(JSON.stringify({ type: "progress", result: result() }) + "\n");
  const fetcher = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(new Response(JSON.stringify({ type: "complete", result: result() }) + "\n")); vi.stubGlobal("fetch", fetcher);
  render(<PositionAnalysisPanel position={initial} />); fireEvent.click(screen.getByRole("button", { name: "Analyze position" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("interrupted")); expect(screen.getByText("+0.32")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Analysis thinking time"), { target: { value: "deep" } });
  await waitFor(() => expect(screen.getByLabelText("Analysis status")).toHaveTextContent("Search complete"));
  expect(JSON.parse(fetcher.mock.calls[1][1].body).preset).toBe("deep");
});
it("manually branches both sides, navigates, rejects illegal moves, and validates starting FEN", () => {
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher); render(<AnalysisWorkspace />);
  play("e2e5"); expect(screen.getByRole("alert")).toHaveTextContent("Illegal move");
  play("e2e4"); play("e7e5"); fireEvent.click(screen.getByRole("button", { name: "Previous" })); play("c7c5");
  expect(screen.getByLabelText("Explored moves")).toHaveTextContent("c5"); expect(screen.getByLabelText("Explored moves")).not.toHaveTextContent("e5");
  fireEvent.click(screen.getByRole("button", { name: "Start" })); expect(screen.getByLabelText("Current FEN")).toHaveTextContent(DEFAULT_POSITION);
  fireEvent.click(screen.getByRole("button", { name: "End" })); expect(screen.getByLabelText("Board status")).toHaveTextContent("White to move");
  fireEvent.click(screen.getByText("Starting position", { exact: true })); fireEvent.change(screen.getByLabelText("Starting FEN"), { target: { value: "bad" } }); fireEvent.click(screen.getByRole("button", { name: "Load position" })); expect(screen.getByRole("alert")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Normal starting position" })); expect(screen.getByLabelText("Current FEN")).toHaveTextContent(DEFAULT_POSITION); expect(fetcher).not.toHaveBeenCalled();
});
it("promotes with the shared picker and respects terminal positions", () => {
  HTMLDialogElement.prototype.showModal = function() { this.setAttribute("open", ""); };
  render(<AnalysisWorkspace />); fireEvent.click(screen.getByText("Starting position", { exact: true }));
  fireEvent.change(screen.getByLabelText("Starting FEN"), { target: { value: "7k/P7/8/8/8/8/8/7K w - - 0 1" } }); fireEvent.click(screen.getByRole("button", { name: "Load position" }));
  play("a7a8"); expect(screen.getByRole("dialog", { name: "Promote your pawn" })).toBeVisible(); fireEvent.click(screen.getByRole("button", { name: "Promote to knight" }));
  expect(screen.getByLabelText("Board status")).toHaveTextContent("Draw"); play("h8h7"); expect(screen.getByRole("alert")).toHaveTextContent("ended");
});
it("offers opt-in analysis in review/exploration and opening authoring while concealing practice", () => {
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  const review = render(<GameReview game={parsePgn("1. e4 e5 *")} userColor="BLACK" status="ENGINE_COMPLETED" />);
  fireEvent.click(screen.getByRole("button", { name: "Start review" })); fireEvent.click(screen.getByRole("tab", { name: "Engine" })); expect(screen.getByRole("button", { name: "Analyze position" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Explore position" })); expect(screen.getByRole("button", { name: "Analyze position" })).toBeVisible(); expect(fetcher).not.toHaveBeenCalled(); review.unmount();
  const editor = render(<OpeningEditor />); expect(screen.getByRole("button", { name: "Analyze position" })).toBeVisible(); expect(fetcher).not.toHaveBeenCalled(); editor.unmount();
  render(<OpeningPractice content={{ ...EMPTY_OPENING, name: "Private line", lines: [{ name: "Line", moves: ["e2e4", "e7e5"] }] }} />);
  expect(screen.queryByRole("button", { name: "Analyze position" })).not.toBeInTheDocument();
});
it("handles fragmented UTF-8 and many valid updates coalesced into one network chunk", async () => {
  const board = new Chess(); board.move("e4"); const value = result(board.fen(), "e7e5", 32);
  const progress = JSON.stringify({ type: "progress", result: value }) + "\n";
  const bytes = new TextEncoder().encode(progress.repeat(500) + JSON.stringify({ type: "complete", result: value }) + "\n");
  const split = bytes.indexOf(0xe2) + 1; // split the UTF-8 ellipsis in the Black move label
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream({ start(output) { output.enqueue(bytes.slice(0, split)); output.enqueue(bytes.slice(split)); output.close(); } }))));
  render(<PositionAnalysisPanel position={{ ...initial, moves: ["e2e4"] }} />); fireEvent.click(screen.getByRole("button", { name: "Analyze position" }));
  await waitFor(() => expect(screen.getByLabelText("Analysis status")).toHaveTextContent("Search complete"));
  expect(screen.getByRole("group", { name: "Line 1" })).toHaveTextContent("1… e5"); expect(screen.getByText("-0.32")).toBeVisible(); expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

// Three candidates with real continuations: the third reaches the second's position by another move order.
function candidates(fen: string, lines: [number, string][]) {
  return positionResult(fen, { perspective: new Chess(fen).turn() === "w" ? "WHITE" : "BLACK", bestMove: lines[0][1].split(" ")[0], evaluation: null,
    variations: lines.map(([value, pv]) => ({ depth: 18, score: { kind: "cp" as const, value, bound: "exact" as const }, pv: pv.split(" ") })) });
}
const opening = candidates(DEFAULT_POSITION, [
  [30, "e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5"],
  [25, "g1f3 d7d5 d2d4 g8f6 c2c4 e7e6"],
  [-40, "d2d4 d7d5 g1f3 g8f6 c2c4 e7e6"],
]);
const complete = (value: unknown) => new Response(JSON.stringify({ type: "complete", result: value }) + "\n");
function boardHost(line: CandidateBoard["line"] = null): CandidateBoard {
  return { line, onOpen: vi.fn(), onStep: vi.fn(), onPlaying: vi.fn(), onClose: vi.fn(), onResult: vi.fn(), onFocus: vi.fn() };
}
it("hands a host's board the candidates: clickable lines in plain notation, the gap to the first choice and shared plans", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => complete(opening)));
  const host = boardHost();
  const { rerender } = render(<PositionAnalysisPanel position={initial} board={host} />); fireEvent.click(screen.getByRole("button", { name: "Analyze position" }));
  await waitFor(() => expect(screen.getByLabelText("Analysis status")).toHaveTextContent("Search complete"));
  expect(screen.getByText(/Best moves for White/)).toBeVisible();
  // The host's board carries the evaluation bar and the arrows.
  expect(screen.queryByRole("img", { name: /Stockfish evaluation/ })).toBeNull();
  expect(host.onResult).toHaveBeenLastCalledWith(opening);
  const first = screen.getByRole("group", { name: "Line 1" });
  expect(first).toHaveTextContent("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 +2 more");
  fireEvent.click(within(first).getByRole("button", { name: "+2 more" })); expect(first).toHaveTextContent("6. Re1 b5 less");
  expect(screen.getByText("−0.05 · practically equal")).toBeVisible(); expect(screen.getByText("−0.70")).toBeVisible();
  expect(screen.getByText("Reaches the same position as line 2")).toBeVisible();
  fireEvent.click(within(first).getByRole("button", { name: "Nf3" })); expect(host.onOpen).toHaveBeenLastCalledWith(opening.candidates[0], DEFAULT_POSITION, 3, false);
  fireEvent.click(screen.getByRole("button", { name: "Play line 2 on the board" })); expect(host.onOpen).toHaveBeenLastCalledWith(opening.candidates[1], DEFAULT_POSITION, 1, true);
  // Pointing at a line asks for its plan; picking it keeps the plan when the pointer leaves.
  const third = screen.getByRole("group", { name: "Line 3" }).parentElement!;
  fireEvent.mouseMove(third, { clientX: 40, clientY: 300 }); expect(host.onFocus).toHaveBeenLastCalledWith(3);
  // A line that merely slides under a resting pointer is not pointed at.
  fireEvent.mouseLeave(third); fireEvent.mouseMove(third, { clientX: 40, clientY: 300 }); expect(host.onFocus).toHaveBeenLastCalledWith(null);
  fireEvent.mouseMove(third, { clientX: 41, clientY: 300 }); expect(host.onFocus).toHaveBeenLastCalledWith(3);
  fireEvent.mouseLeave(third); expect(host.onFocus).toHaveBeenLastCalledWith(null);
  fireEvent.click(screen.getByRole("button", { name: "2. Nf3" })); expect(host.onFocus).toHaveBeenLastCalledWith(2);
  // The line on the board is marked in its candidate, with its own controls.
  const stepping = boardHost({ rank: 1, index: 3, playing: false });
  rerender(<PositionAnalysisPanel position={initial} board={stepping} />);
  expect(within(screen.getByRole("group", { name: "Line 1" })).getByRole("button", { name: "Nf3" })).toHaveAttribute("aria-current", "step");
  fireEvent.click(screen.getByRole("button", { name: "Next move of the line" })); expect(stepping.onStep).toHaveBeenCalledWith(4);
  fireEvent.click(screen.getByRole("button", { name: "Previous move of the line" })); expect(stepping.onStep).toHaveBeenCalledWith(2);
  fireEvent.click(screen.getByRole("button", { name: "Back to the game" })); expect(stepping.onClose).toHaveBeenCalled();
});
it("shows live candidates on the review board and steps a candidate's line without searching again", async () => {
  const board = new Chess(); board.move("e4");
  const replies = candidates(board.fen(), [[30, "e7e5 g1f3 b8c6 f1b5"], [15, "c7c5 g1f3 d7d6"]]);
  const fetcher = vi.fn(async () => complete(replies)); vi.stubGlobal("fetch", fetcher);
  render(<GameReview game={parsePgn("1. e4 e5 2. Nf3 Nc6 *")} userColor="WHITE" status="ENGINE_COMPLETED" />);
  fireEvent.click(screen.getByRole("button", { name: "Start review" })); fireEvent.click(screen.getByRole("tab", { name: "Engine" }));
  fireEvent.click(screen.getByRole("button", { name: "Analyze position" }));
  await waitFor(() => expect(screen.getByLabelText("Analysis status")).toHaveTextContent("Search complete"));
  expect(screen.getByText(/Best moves for Black/)).toBeVisible();
  // Both first moves are on the board, the first choice in the strong colour and drawn last, and the bar follows the live score.
  const arrows = () => [...document.querySelectorAll("path[marker-end]")].map(path => path.getAttribute("stroke"));
  await waitFor(() => expect(arrows()).toEqual(["rgba(124, 179, 66, 0.5)", "#7cb342"]));
  expect(screen.getByRole("img", { name: /Stockfish evaluation/ })).toHaveAccessibleName("Stockfish evaluation: -0.30 pawns");
  // Pointing at a line swaps them for that line's own next moves: Black's e5 and Nc6.
  fireEvent.mouseMove(screen.getByRole("group", { name: "Line 1" }).parentElement!, { clientX: 40, clientY: 300 }); expect(arrows()).toHaveLength(2); expect(arrows()).not.toContain("rgba(124, 179, 66, 0.5)");
  fireEvent.mouseLeave(screen.getByRole("group", { name: "Line 1" }).parentElement!);
  fireEvent.click(within(screen.getByRole("group", { name: "Line 1" })).getByRole("button", { name: "Nf3" }));
  expect(screen.getByText(/Engine line 1, step 2 of 4/)).toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Engine line 1" })).toHaveTextContent("1…e52.Nf3Nc63.Bb5");
  fireEvent.keyDown(document, { key: "ArrowRight" }); expect(screen.getByText(/Engine line 1, step 3 of 4/)).toBeInTheDocument();
  expect(within(screen.getByRole("group", { name: "Line 1" })).getByRole("button", { name: "Nc6" })).toHaveAttribute("aria-current", "step");
  // The search stays on the position the line came from: past the request delay, nothing new was asked for.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 600)); });
  expect(fetcher).toHaveBeenCalledTimes(1); expect(screen.getByText("-0.15")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Back to the game" }));
  expect(screen.queryByText(/Engine line/)).toBeNull(); expect(screen.getByText(/Half-move 1 of 4/)).toBeInTheDocument();
  // A line can also play itself, a move a second.
  fireEvent.click(screen.getByRole("button", { name: "Play line 2 on the board" })); expect(screen.getByText(/Engine line 2, step 1 of 3/)).toBeInTheDocument();
  await waitFor(() => expect(screen.getByText(/Engine line 2, step 3 of 3/)).toBeInTheDocument(), { timeout: 4000 });
  fireEvent.keyDown(document, { key: "Escape" }); expect(screen.queryByText(/Engine line/)).toBeNull();
});
