import { fireEvent, render, screen, waitFor, act } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
import { AnalysisControls } from "@/components/games/analysis-controls";
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
it("disables repeated submission and refreshes after completion", async () => {
  let resolve!: (response: Response) => void;
  const fetch = vi.fn(() => new Promise<Response>(done => { resolve = done; }));
  vi.stubGlobal("fetch", fetch);
  render(<AnalysisControls gameId="game" status="PENDING" error={null} leaseUntil={null} />);
  fireEvent.click(screen.getByRole("button", { name: "Analyze game" }));
  expect(screen.getByRole("button", { name: "Analyzing…" })).toBeDisabled();
  await act(async () => resolve(Response.json({ status: "ENGINE_COMPLETED" })));
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/games/game/analyze", { method: "POST" });
  expect(refresh).toHaveBeenCalledOnce();
});
it("offers retry after engine failure and retains a safe response", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: { message: "Engine failed. Please retry." } }, { status: 500 })));
  render(<AnalysisControls gameId="game" status="FAILED" error="Saved failure" leaseUntil={null} />);
  fireEvent.click(screen.getByRole("button", { name: "Retry analysis" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Engine failed");
  expect(screen.getByRole("button", { name: "Retry analysis" })).toBeEnabled();
});
it("shows recovery information for a running game and no run button when complete", () => {
  const { rerender } = render(<AnalysisControls gameId="game" status="ENGINE_RUNNING" error={null} leaseUntil="2026-09-22T10:00:00.000Z" />);
  expect(screen.getByText(/until 2026-09-22/)).toBeVisible();
  rerender(<AnalysisControls gameId="game" status="ENGINE_COMPLETED" error={null} leaseUntil={null} />);
  expect(screen.queryByRole("button", { name: "Retry analysis" })).toBeNull();
});
it("checks persisted status after a transport failure", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("private")));
  render(<AnalysisControls gameId="game" status="PENDING" error={null} leaseUntil={null} />);
  fireEvent.click(screen.getByRole("button", { name: "Analyze game" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Connection lost");
  await waitFor(() => expect(refresh).toHaveBeenCalled());
});
it.each(["ENGINE_RUNNING", "AI_RUNNING"] as const)("locks active %s runs and refreshes persisted progress", async status => {
  vi.useFakeTimers();
  const { rerender, unmount } = render(<AnalysisControls gameId="game" status={status} error={null} leaseUntil="2099-01-01T00:00:00.000Z" />);
  expect(screen.getByRole("button", { name: "Analysis in progress…" })).toBeDisabled();
  await act(async () => vi.advanceTimersByTime(2000));
  expect(refresh).toHaveBeenCalled();
  rerender(<AnalysisControls gameId="game" status="COMPLETED" error={null} leaseUntil={null} />);
  expect(screen.getByRole("status")).toHaveTextContent("Review ready");
  refresh.mockClear();
  await act(async () => vi.advanceTimersByTime(4000));
  expect(refresh).not.toHaveBeenCalled();
  unmount(); vi.useRealTimers();
});
it("enables coaching recovery when its lease expires", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-28T12:00:00Z"));
  render(<AnalysisControls gameId="game" status="AI_RUNNING" error={null} leaseUntil="2026-09-28T12:00:01Z" />);
  await act(async () => vi.advanceTimersByTime(2000));
  expect(screen.getByRole("button", { name: "Retry coaching" })).toBeEnabled();
  vi.useRealTimers();
});
it("reports a nonfatal coaching failure returned by the combined request", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ coaching: { status: "AI_FAILED", message: "Configure ANTHROPIC_API_KEY. Engine review is available." } })));
  render(<AnalysisControls gameId="game" status="ENGINE_COMPLETED" error={null} leaseUntil={null} />);
  fireEvent.click(screen.getByRole("button", { name: "Retry coaching" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("ANTHROPIC_API_KEY");
});
it("starts an imported game once and consumes the auto-start URL", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ coaching: { status: "COMPLETED" } })));
  const replace = vi.spyOn(window.history, "replaceState");
  const { rerender } = render(<AnalysisControls autoStart gameId="game" status="PENDING" error={null} leaseUntil={null} />);
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  rerender(<AnalysisControls autoStart gameId="game" status="FAILED" error="Engine unavailable" leaseUntil={null} />);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(replace).toHaveBeenCalledWith(window.history.state, "", "/games/game");
  replace.mockRestore();
});
it("only regenerates on explicit action using the displayed revision", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ coaching: { status: "COMPLETED" } }));
  vi.stubGlobal("fetch", fetch);
  render(<AnalysisControls gameId="game" status="COMPLETED" error={null} leaseUntil={null} coachingRevision={7} />);
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
  fireEvent.click(screen.getByText("Review options"));
  fireEvent.click(screen.getByRole("button", { name: "Regenerate coaching" }));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/games/game/coaching", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"expectedRevision":7}' });
});
it("offers no AI request on a finished review while AI coaching is off", () => {
  render(<AnalysisControls gameId="game" status="COMPLETED" error={null} leaseUntil={null} aiCoaching={false} hasCoaching={false} />);
  expect(screen.getByRole("status")).toHaveTextContent("Review ready");
  fireEvent.click(screen.getByText("Review options"));
  expect(screen.getAllByRole("button").map(button => button.textContent)).toEqual(["Analyze again"]);
  expect(screen.getByText(/Analyze again to run Stockfish/)).not.toHaveTextContent(/\bAI\b|coaching/i);
});
it("runs a finished review again on explicit action and says what it replaces", async () => {
  let resolve!: (response: Response) => void;
  const fetch = vi.fn(() => new Promise<Response>(done => { resolve = done; }));
  vi.stubGlobal("fetch", fetch);
  render(<AnalysisControls gameId="game" status="COMPLETED" error={null} leaseUntil={null} coachingRevision={3} savedDepth={12} engineDepth={18} />);
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Review options"));
  const text = screen.getByText(/Analyze again to run Stockfish/);
  expect(text).toHaveTextContent("They were searched to depth 12; a new review searches to depth 18.");
  expect(text).toHaveTextContent("The coaching is written again for the new results, with a new AI request.");
  fireEvent.click(screen.getByRole("button", { name: "Analyze again" }));
  expect(screen.getByRole("button", { name: "Analyzing…" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Regenerate coaching" })).toBeDisabled();
  await act(async () => resolve(Response.json({ engine: { status: "ENGINE_COMPLETED" }, coaching: { status: "COMPLETED" } })));
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/games/game/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"again":true}' });
  expect(refresh).toHaveBeenCalledOnce();
});
it("names the depths only when a new review would search deeper", () => {
  render(<AnalysisControls gameId="game" status="COMPLETED" error={null} leaseUntil={null} savedDepth={18} engineDepth={18} />);
  fireEvent.click(screen.getByText("Review options"));
  expect(screen.getByText(/Analyze again to run Stockfish/)).not.toHaveTextContent("depth");
});
it.each([
  [{ savedDepth: 18, engineNodes: 1_000_000 }, "They were searched to depth 18; a new review searches through 1,000,000 positions for every move."],
  [{ savedDepth: 24, savedNodes: 500_000, engineNodes: 1_000_000 }, "They were searched through 500,000 positions for every move; a new review searches through 1,000,000 positions for every move."],
  [{ savedDepth: 24, savedNodes: 1_000_000, engineDepth: 18 }, "They were searched through 1,000,000 positions for every move; a new review searches to depth 18."],
])("names a review's node limit in place of its depth (%#)", (limits, sentence) => {
  render(<AnalysisControls gameId="game" status="COMPLETED" error={null} leaseUntil={null} {...limits} />);
  fireEvent.click(screen.getByText("Review options"));
  expect(screen.getByText(/Analyze again to run Stockfish/)).toHaveTextContent(sentence);
});
it.each([
  { savedDepth: 30, savedNodes: 1_000_000, engineNodes: 1_000_000 }, { savedDepth: 30, savedNodes: 2_000_000, engineNodes: 1_000_000 },
  { savedDepth: 30, savedNodes: 1_000_000 }, { engineNodes: 1_000_000 },
])("leaves the limits out when a new review would not search more, or one of them is unknown (%#)", limits => {
  render(<AnalysisControls gameId="game" status="COMPLETED" error={null} leaseUntil={null} {...limits} />);
  fireEvent.click(screen.getByText("Review options"));
  expect(screen.getByText(/Analyze again to run Stockfish/)).not.toHaveTextContent("They were searched");
});
it("says that analyzing again removes coaching when AI coaching is off", () => {
  render(<AnalysisControls gameId="game" status="COMPLETED" error={null} leaseUntil={null} aiCoaching={false} hasCoaching />);
  fireEvent.click(screen.getByText("Review options"));
  expect(screen.getByText(/Analyze again to run Stockfish/)).toHaveTextContent("is removed; AI coaching is off in Settings");
  expect(screen.queryByRole("button", { name: "Regenerate coaching" })).toBeNull();
});
it("offers analyzing again beside a coaching retry, and not while a review runs", () => {
  const { rerender } = render(<AnalysisControls gameId="game" status="ENGINE_COMPLETED" error={null} leaseUntil={null} hasCoaching={false} />);
  fireEvent.click(screen.getByText("Review options"));
  expect(screen.getByRole("button", { name: "Retry coaching" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Analyze again" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Add AI coaching" })).toBeNull();
  for (const status of ["PENDING", "ENGINE_RUNNING", "AI_RUNNING", "FAILED"] as const) {
    rerender(<AnalysisControls gameId="game" status={status} error={null} leaseUntil={null} />);
    expect(screen.queryByText("Review options")).toBeNull();
  }
});
it("finishes a review left waiting for coaching without asking for coaching", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ engine: { status: "ENGINE_COMPLETED" }, coaching: { status: "DISABLED" } }));
  vi.stubGlobal("fetch", fetch);
  render(<AnalysisControls gameId="game" status="ENGINE_COMPLETED" error={null} leaseUntil={null} aiCoaching={false} hasCoaching={false} />);
  expect(screen.getByRole("status")).toHaveTextContent("Engine results saved.");
  expect(screen.getByRole("status")).not.toHaveTextContent("Coaching");
  fireEvent.click(screen.getByRole("button", { name: "Finish review" }));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/games/game/analyze", { method: "POST" });
  expect(screen.queryByRole("alert")).toBeNull();
});
it("offers to add coaching to an engine-only review once AI coaching is on", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ coaching: { status: "COMPLETED" } }));
  vi.stubGlobal("fetch", fetch);
  render(<AnalysisControls gameId="game" status="COMPLETED" error={null} leaseUntil={null} coachingRevision={0} hasCoaching={false} />);
  fireEvent.click(screen.getByText("Review options"));
  expect(screen.getByText(/Stockfish results only/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Regenerate coaching" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add AI coaching" }));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/games/game/coaching", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"expectedRevision":0}' });
});
