import { requireUser } from "@/lib/auth/session";
import { AnalysisControls } from "@/components/games/analysis-controls";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { findGame } from "@/lib/games/queries";
import { getCoachingSelection } from "@/lib/coaching/settings";
import { reviewLimit } from "@/lib/analysis/client";
import { GameReview } from "@/components/games/game-review";
import { PuzzleGenerationControls } from "@/components/puzzles/generation-controls";
import { listPracticePuzzles } from "@/lib/puzzles/practice-repository";
import { puzzleSummary } from "@/lib/puzzles/repository";

export const dynamic = "force-dynamic";
export const metadata = { title: "Game review | Chess Coach" };

export default async function SavedGamePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<{ analyze?: string; ply?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const query = await searchParams;
  const autoStart = query?.analyze === "1";
  const initialPly = /^\d+$/.test(query?.ply ?? "") ? Number(query!.ply) : 0;
  const saved = await findGame(getDb(), id, user.id);
  if (!saved) notFound();
  const [generation, puzzles, coaching] = await Promise.all([puzzleSummary(getDb(), id, user.id), listPracticePuzzles(getDb(), user.id, id), getCoachingSelection(getDb(), user.id)]);
  // The deepest search among the saved results is the depth that review ran at; positions that end the game are not searched.
  const savedDepth = Math.max(0, ...saved.game.moves.map(move => move.analysis?.before?.depth ?? 0)) || null;
  // A finished review comes from one run, so its first result tells the limit of them all.
  const savedNodes = saved.game.moves.find(move => move.analysis)?.analysis?.nodes ?? null;
  const limit = reviewLimit();
  return <main id="main-content" className="px-4 py-4 sm:px-8 4xl:px-14">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-[var(--fg-3)]"><Link href="/" className="hover:underline">Dashboard</Link><span aria-hidden="true">/</span><Link href="/games" className="hover:underline">Your games</Link><span aria-hidden="true">/</span><span className="text-[var(--fg-2)]">Game review</span></nav>
      <AnalysisControls savedDepth={savedDepth} savedNodes={savedNodes} engineDepth={limit.depth} engineNodes={limit.nodes} coachingRevision={saved.coachingRevision} aiCoaching={coaching.enabled} hasCoaching={Boolean(saved.game.coaching)} autoStart={autoStart} gameId={saved.id} status={saved.status} error={saved.analysisError} leaseUntil={saved.analysisLeaseUntil} />
    </div>
    <GameReview key={`${saved.id}:${initialPly}`} initialPly={initialPly} gameId={saved.id} game={saved.game} userColor={saved.userColor} status={saved.status} aiCoaching={coaching.enabled}
      practiceHref={puzzles.rows.length > 0 ? `/puzzles?game=${id}` : undefined} />
    {puzzles.rows.length > 0 && <section aria-label="Personal puzzles" className="mt-6 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Practice your key moments</h2><Link href={`/puzzles?game=${id}`} className="text-sm font-semibold underline">Practice all puzzles →</Link></div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3 4xl:grid-cols-5">{puzzles.rows.map(puzzle => {
        const move = saved.game.moves.find(move => move.ply === puzzle.sourcePly);
        const progress = puzzle.progress[0];
        return <Link key={puzzle.id} href={`/puzzles/${puzzle.id}`} className="rounded-xl border border-[var(--border-light)] p-4 transition-colors hover:bg-[var(--surface-2)]"><p className="text-sm font-semibold">Find the best continuation</p><p className="mt-2 text-xs text-[var(--fg-3)]">{move ? `Move ${move.moveNumber}${move.color === "BLACK" ? "…" : "."}` : `Half-move ${puzzle.sourcePly}`} · {progress?.completedAt ? progress.completionAssisted ? "Solved with assistance" : "Solved unassisted ✓" : progress ? "In progress" : "Not attempted"}</p></Link>;
      })}</div>
    </section>}
    <PuzzleGenerationControls key={saved.id} gameId={id} ready={saved.status !== "ENGINE_RUNNING" && saved.game.moves.length > 0 && saved.game.moves.every(move => move.analysis)} generation={generation} />
  </main>;
}
