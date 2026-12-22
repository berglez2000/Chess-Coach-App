import type { library } from "./repository";

type Material = Awaited<ReturnType<typeof library>>[number];
type Chapter = Material["chapters"][number];
type Exercise = Chapter["exercises"][number];

/** How the learner stands on an exercise: solved without help, solved with help, attempted, untouched, or not yet published. */
export type ExerciseStatus = "clean" | "assisted" | "started" | "todo";

export function exerciseStatus(exercise: Exercise): ExerciseStatus | "draft" {
  if (!exercise.published) return "draft";
  const progress = exercise.published.progress[0];
  return progress?.completedAt ? progress.completionAssisted ? "assisted" : "clean" : progress ? "started" : "todo";
}

const solved = (exercise: Exercise) => !!exercise.published?.progress[0]?.completedAt;

/** A chapter's counts and the exercise to open next: one already attempted, else the first unsolved, else the first. */
export function chapterOverview(chapter: Chapter) {
  const playable = chapter.exercises.filter(exercise => exercise.published);
  const done = playable.filter(solved).length;
  const next = playable.find(exercise => exercise.published!.progress.length && !solved(exercise)) ?? playable.find(exercise => !solved(exercise)) ?? playable[0];
  const status = playable.length && done === playable.length ? "done" : playable.some(exercise => exercise.published!.progress.length) ? "started" : "todo";
  return { playable, done, total: playable.length, next, status } as const;
}

/** A material's counts and where to continue: the first chapter, in book order, that still has unsolved exercises. */
export function materialOverview(material: Material) {
  const chapters = material.chapters.map(chapter => ({ chapter, ...chapterOverview(chapter) }));
  const done = chapters.reduce((sum, chapter) => sum + chapter.done, 0);
  const total = chapters.reduce((sum, chapter) => sum + chapter.total, 0);
  const current = chapters.find(chapter => chapter.total && chapter.done < chapter.total) ?? chapters.find(chapter => chapter.total);
  const started = chapters.some(chapter => chapter.status !== "todo");
  return { chapters, done, total, started, continueAt: current?.next ? { chapter: current.chapter, exercise: current.next } : null };
}
