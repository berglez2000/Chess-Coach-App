import Link from "next/link";
import { CuriositiesLesson } from "@/components/learning/curiosities-lesson";
import { PinLesson } from "@/components/learning/pin-lesson";
import { SkewerLesson } from "@/components/learning/skewer-lesson";
import { DrawingTacticsLesson } from "@/components/learning/drawing-tactics-lesson";
import { MixedMotifsWhiteLesson } from "@/components/learning/mixed-motifs-white-lesson";
import { MixedMotifsBlackLesson } from "@/components/learning/mixed-motifs-black-lesson";
import { PromotionLesson } from "@/components/learning/promotion-lesson";
import { DecoySacrificeLesson } from "@/components/learning/decoy-sacrifice-lesson";
import { DeflectionLesson } from "@/components/learning/deflection-lesson";
import { DoubleCheckLesson } from "@/components/learning/double-check-lesson";
import { DiscoveredCheckLesson } from "@/components/learning/discovered-check-lesson";
import { DiscoveredAttackLesson } from "@/components/learning/discovered-attack-lesson";
import { DoubleAttackLesson } from "@/components/learning/double-attack-lesson";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { library } from "@/lib/learning/repository";
import { chapterOverview, exerciseStatus } from "@/lib/learning/overview";
import { ContentForm } from "@/components/learning/content-form";
import styles from "@/components/learning/learning.module.css";
import { LearningProgress, StatusLegend } from "@/components/learning/progress";
export const dynamic = "force-dynamic";
const tileLabels = { clean: "✓ Solved", assisted: "✓ With help", started: "Attempted", todo: "Not started", draft: "Draft" } as const;
export default async function ChapterPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(); const { id } = await params; const materials = await library(getDb(), user.id);
  const material = materials.find(m => m.chapters.some(c => c.id === id)); const chapter = material?.chapters.find(c => c.id === id); if (!material || !chapter) notFound();
  const editable = material.ownerId === user.id && !material.shared;
  const { done, total, next, status } = chapterOverview(chapter);
  const index = material.chapters.indexOf(chapter); const previous = material.chapters[index - 1]; const following = material.chapters[index + 1];
  return <main id="main-content" className={styles.page}>
    <nav className={styles.breadcrumb} aria-label="Breadcrumb"><Link href="/learning/materials">Learning library</Link><span>/</span><Link href={`/learning/${material.id}`}>{material.title}</Link><span>/</span><span>{chapter.title}</span></nav>
    <header className={styles.pageHead}>
      <div><p className={styles.eyebrow}>Chapter {index + 1} of {material.chapters.length}</p><h1>{chapter.title}</h1><p className={styles.meta}><span>{done} / {total} current exercises completed</span></p></div>
      {next ? <Link className={`${styles.primary} ${styles.big}`} href={`/learning/exercises/${next.id}`}>{status === "done" ? "Repeat chapter practice" : "Resume chapter"}</Link> : <p className={styles.meta}>No published exercises to practice yet.</p>}
    </header>
    <div className={styles.chapterBar}><LearningProgress completed={done} total={total}/><StatusLegend/></div>
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Double attack" && <DoubleAttackLesson />}
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Discovered attack" && <DiscoveredAttackLesson />}
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Discovered check" && <DiscoveredCheckLesson />}
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Double check" && <DoubleCheckLesson />}
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Pin" && <PinLesson />}
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Skewer" && <SkewerLesson />}
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Deflection" && <DeflectionLesson />}
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Decoy sacrifice" && <DecoySacrificeLesson />}
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Promotion" && <PromotionLesson />}
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Drawing tactics" && <DrawingTacticsLesson />}
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Mixed motifs: White" && <MixedMotifsWhiteLesson />}
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Mixed motifs: Black" && <MixedMotifsBlackLesson />}
    {material.title === "1001 chess exercises for beginners" && chapter.title === "Curiosities" && <CuriositiesLesson />}
    <h2 className={styles.sectionTitle}>Exercises</h2>
    <ol className={styles.tiles}>{chapter.exercises.map(exercise => {
      const state = exerciseStatus(exercise); const current = exercise.id === next?.id && status !== "done";
      const content = <><span className={styles.tileNumber}>{exercise.number}</span><span className={styles.tileTitle}>{exercise.title}</span><span className={styles.tileStatus}>{current ? "Up next" : tileLabels[state]}</span></>;
      return <li key={exercise.id} className={`${styles.tile} ${styles[state]} ${current ? styles.current : ""}`}>
        {exercise.published ? <Link className={styles.tileLink} href={`/learning/exercises/${exercise.id}`} aria-label={`${exercise.number}. ${exercise.title}`}>{content}</Link> : <div className={styles.tileLink}>{content}</div>}
        {editable && exercise.status !== "PUBLISHED" && <span className={styles.tileDraft} title={exercise.published ? "The prior published revision remains playable" : undefined}>{exercise.status.toLowerCase()}{exercise.published ? ` · live rev. ${exercise.published.version}` : ""}</span>}
        {editable && <Link className={styles.tileEdit} href={`/learning/exercises/${exercise.id}/edit`} aria-label={`Edit exercise ${exercise.number}`} title="Edit exercise">✎</Link>}
      </li>;
    })}</ol>
    <nav className={styles.chapterNav} aria-label="Chapters">
      {previous ? <Link href={`/learning/chapters/${previous.id}`}>← {previous.title}</Link> : <span/>}
      <Link href={`/learning/${material.id}`}>All chapters</Link>
      {following ? <Link href={`/learning/chapters/${following.id}`}>{following.title} →</Link> : <span/>}
    </nav>
    {editable && <><Link className={`${styles.button} ${styles.addExercise}`} href={`/learning/new?chapter=${id}`}><span aria-hidden="true">＋</span>Add exercise</Link>
      <details className={styles.accordion}><summary>Edit chapter</summary><ContentForm kind="chapter" label="Save chapter" initial={{ id: chapter.id, materialId: material.id, title: chapter.title, order: chapter.order, expectedRevision: chapter.revision }} /></details></>}
  </main>;
}
