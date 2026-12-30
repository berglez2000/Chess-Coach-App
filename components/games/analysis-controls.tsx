"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { AnalysisStatus } from "@/types/saved-game";

const stages: Record<AnalysisStatus, string> = {
  PENDING: "Game saved. Ready for analysis.",
  ENGINE_RUNNING: "Stockfish is analyzing and saving move results.",
  ENGINE_COMPLETED: "Engine results saved. Coaching is available to run or retry.",
  AI_RUNNING: "Generating, validating, and saving coaching. Engine review is available below.",
  COMPLETED: "Analysis and coaching saved. Your review is ready.",
  FAILED: "Analysis stopped. Your game and saved move results are available below.",
};

type Action = "analyze" | "coaching" | "again";
const count = (nodes: number) => nodes.toLocaleString("en-US");

export function AnalysisControls({ gameId, status, error, leaseUntil, coachingRevision = 0, autoStart = false, aiCoaching = true, hasCoaching = true, savedDepth = null, engineDepth = null, savedNodes = null, engineNodes = null }: {
  gameId: string; status: AnalysisStatus; error: string | null; leaseUntil: string | null; autoStart?: boolean; coachingRevision?: number;
  /** False when the user turned AI coaching off in Settings: the engine results are the whole review. */
  aiCoaching?: boolean;
  /** Whether this review already has saved coaching. */
  hasCoaching?: boolean;
  /** The depth the saved engine results were searched to, and the depth a review searches to now; null when unknown. */
  savedDepth?: number | null;
  engineDepth?: number | null;
  /** The node limit of the saved searches and of a review's searches now, when they have one; it then stands in for the depth. */
  savedNodes?: number | null;
  engineNodes?: number | null;
}) {
  const router = useRouter();
  const [action, setAction] = useState<Action | null>(null);
  const pending = action !== null;
  const [message, setMessage] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const submitted = useRef(false);
  const autoStarted = useRef(false);
  const running = status === "ENGINE_RUNNING" || status === "AI_RUNNING";
  const locked = running && Boolean(leaseUntil) && (now === 0 || Date.parse(leaseUntil!) >= now);
  const canRun = status !== "COMPLETED";
  const coaching = status === "ENGINE_COMPLETED" || status === "AI_RUNNING";
  const finished = status === "COMPLETED" || status === "ENGINE_COMPLETED";
  // What limited the saved searches and what limits a new review's: a node count when there is one, else the depth.
  const savedLimit = savedNodes ? `through ${count(savedNodes)} positions for every move` : savedDepth ? `to depth ${savedDepth}` : null;
  const newLimit = engineNodes ? `through ${count(engineNodes)} positions for every move` : engineDepth ? `to depth ${engineDepth}` : null;
  // Worth naming when a new review searches more by the same measure, or is limited by the other one.
  const more = Boolean(savedNodes) !== Boolean(engineNodes) || (engineNodes ? savedNodes! < engineNodes : savedDepth! < engineDepth!);

  const analyze = useCallback(async (action: Action = "analyze") => {
    if (submitted.current) return;
    submitted.current = true;
    setAction(action); setMessage(null);
    try {
      const json = (body: object) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const response = await fetch(`/api/games/${gameId}/${action === "coaching" ? "coaching" : "analyze"}`,
        action === "coaching" ? json({ expectedRevision: coachingRevision }) : action === "again" ? json({ again: true }) : { method: "POST" });
      const body = await response.json();
      if (!response.ok) setMessage(body.error?.message ?? "Analysis failed. Please retry.");
      else if (body.coaching?.message) setMessage(body.coaching.message);
    } catch {
      setMessage("Connection lost. Refresh to check the saved analysis status before retrying.");
    } finally {
      submitted.current = false;
      setAction(null); router.refresh();
    }
  }, [gameId, router, coachingRevision]);

  useEffect(() => {
    if (!running && !pending) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      router.refresh();
    }, 2000);
    return () => clearInterval(timer);
  }, [running, pending, router]);

  useEffect(() => {
    if (!autoStart || autoStarted.current) return;
    const timer = setTimeout(() => {
      autoStarted.current = true;
      // Consume the import intent before starting; reloads never auto-retry failures.
      window.history.replaceState(window.history.state, "", `/games/${gameId}`);
      if (status === "PENDING") void analyze();
    }, 0);
    return () => clearTimeout(timer);
  }, [autoStart, gameId, status, analyze]);

  return <section className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-label="Game analysis" aria-busy={pending || locked}>
    <p role="status" className={status === "COMPLETED" ? "inline-flex rounded-full bg-[var(--green-subtle)] px-3 py-1 text-sm font-medium" : ""}>{status === "COMPLETED" ? "✓ Review ready" : !aiCoaching && status === "ENGINE_COMPLETED" ? "Engine results saved." : stages[status]}</p>
    {error && <p className="text-[var(--status-error)]">{error}</p>}
    {running && <p className="text-sm">Status updates automatically. An interrupted run can be retried after its recovery window{leaseUntil ? ` (until ${leaseUntil.replace("T", " ").slice(0, 19)} UTC)` : ""}. The server checks whether recovery is safe.</p>}
    {canRun && <button onClick={() => void analyze()} disabled={pending || locked} className="rounded-lg bg-[var(--green)] px-5 py-3 font-semibold text-[var(--on-green)] disabled:opacity-50">
      {pending ? "Analyzing…" : locked ? "Analysis in progress…" : status === "PENDING" ? "Analyze game" : coaching ? aiCoaching ? "Retry coaching" : "Finish review" : "Retry analysis"}
    </button>}
    {finished && <details className="relative text-sm"><summary className="cursor-pointer font-medium">Review options</summary><div className="mt-3 max-w-lg space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
      {status === "COMPLETED" && aiCoaching && <>
        {hasCoaching
          ? <p className="text-sm">Regenerate using the provider saved in <Link href="/settings" className="underline">Settings</Link>. This makes a new AI request. Current coaching stays available until a replacement succeeds; Stockfish results are reused.</p>
          : <p className="text-sm">This review has Stockfish results only. Add coaching using the provider saved in <Link href="/settings" className="underline">Settings</Link>. This makes a new AI request; Stockfish results are reused.</p>}
        <button onClick={() => void analyze("coaching")} disabled={pending} className="rounded-lg border border-[var(--border)] px-5 py-3 font-semibold disabled:opacity-50">{action === "coaching" ? "Generating coaching…" : hasCoaching ? "Regenerate coaching" : "Add AI coaching"}</button>
      </>}
      <p className="text-sm">Analyze again to run Stockfish on every move and replace the saved results.
        {savedLimit && newLimit && more ? ` They were searched ${savedLimit}; a new review searches ${newLimit}.` : ""}
        {aiCoaching ? hasCoaching ? " The coaching is written again for the new results, with a new AI request." : " Coaching is then written for the new results, with a new AI request."
          : hasCoaching ? " The coaching was written for the old results and is removed; AI coaching is off in Settings, so none replaces it." : ""}
        {" "}A long game can take a minute or more.</p>
      <button onClick={() => void analyze("again")} disabled={pending} className="rounded-lg border border-[var(--border)] px-5 py-3 font-semibold disabled:opacity-50">{action === "again" ? "Analyzing…" : "Analyze again"}</button>
    </div></details>}
    {status !== "COMPLETED" && <button onClick={() => router.refresh()} className="ml-4 text-[var(--green)] hover:underline">Refresh status</button>}
    {pending && <p className="text-sm">Request in progress. Saved stages update automatically; you can review saved moves below.</p>}
    {message && <p role="alert" className="text-[var(--status-error)]">{message}</p>}
  </section>;
}
