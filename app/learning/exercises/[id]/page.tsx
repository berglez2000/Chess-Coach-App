import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { library, practice } from "@/lib/learning/repository";
import { PuzzleSolver } from "@/components/puzzles/puzzle-solver";
import { exerciseStatus, type ExerciseStatus } from "@/lib/learning/overview";
import styles from "@/components/learning/practice.module.css";
export const dynamic = "force-dynamic";
export default async function PracticeExercise({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ revision?: string }> }) {
  const user = await requireUser(); const { id } = await params; const { revision } = await searchParams; const db = getDb();
  const puzzle = await practice(db, user.id, id, revision); if (!puzzle) notFound();
  if (!revision) redirect(`/learning/exercises/${id}?revision=${puzzle.learning.revisionId}`);
  const material = (await library(db, user.id)).find(m => m.chapters.some(c => c.exercises.some(e => e.id === id)));
  const chapter = material?.chapters.find(c => c.exercises.some(e => e.id === id)); const exercise = chapter?.exercises.find(e => e.id === id); if (!chapter || !exercise || !material) notFound();
  const siblings = chapter.exercises.filter(e => e.published); const index = siblings.findIndex(e => e.id === id);
  const exercises = siblings.map(e => ({ id: e.id, number: e.number, title: e.title, status: exerciseStatus(e) as ExerciseStatus, url: `/learning/exercises/${e.id}`, current: e.id === id }));
  return <main id="main-content" className={styles.page}>
    <header className={styles.topbar}><nav aria-label="Learning context" className={styles.breadcrumb}><Link href="/learning/materials">Learning library</Link><span>/</span><Link href={`/learning/${material.id}`}>{material.title}</Link><span>/</span><Link href={`/learning/chapters/${chapter.id}`}>{chapter.title}</Link></nav><span className={styles.counter}>Exercise {index + 1} / {siblings.length}</span></header>
    {puzzle.learning.revisionId !== exercise.published?.id && <p className="mt-3 text-sm">You are finishing an earlier revision. Its completion stays in history; the revised exercise needs a fresh solve.</p>}
    {exercise.published && exercise.published.version > 1 && <p className="mt-2 text-sm">This exercise has been revised. Chapter totals use the current revision.</p>}
    <PuzzleSolver key={puzzle.learning.revisionId} initialPuzzle={puzzle} nextId={null} learningNavigation={{ title: exercise.title, chapterTitle: chapter.title, number: exercise.number, chapterUrl: `/learning/chapters/${chapter.id}`, previousUrl: index > 0 ? `/learning/exercises/${siblings[index-1].id}` : null, nextUrl: siblings[index+1] ? `/learning/exercises/${siblings[index+1].id}` : null, exercises }} />
  </main>;
}
