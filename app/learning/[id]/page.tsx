import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { library } from "@/lib/learning/repository";
import { exerciseStatus, materialOverview } from "@/lib/learning/overview";
import { ContentForm } from "@/components/learning/content-form";
import styles from "@/components/learning/learning.module.css";
import { LearningProgress, StatusLegend } from "@/components/learning/progress";
export const dynamic = "force-dynamic";
const statusLabels = { done: "Completed", started: "In progress", todo: "Not started" } as const;
export default async function MaterialPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(); const { id } = await params;
  const material = (await library(getDb(), user.id)).find(row => row.id === id); if (!material) notFound();
  const editable = material.ownerId === user.id && !material.shared;
  const { chapters, done, total, started, continueAt } = materialOverview(material);
  const finished = total > 0 && done === total;
  return <main id="main-content" className={styles.page}>
    <nav className={styles.breadcrumb} aria-label="Breadcrumb"><Link href="/learning/materials">Learning library</Link><span>/</span><span>{material.title}</span></nav>
    <header className={styles.pageHead}>
      <div><h1>{material.title}</h1><div className={styles.meta}><span className={`${styles.badge} ${material.shared ? styles.shared : ""}`}>{material.shared ? "Shared · Read-only" : "Private material"}</span>{material.edition && <span>{material.edition}</span>}<span>{chapters.length} chapters</span><span>{total} exercises</span></div></div>
      {continueAt && <Link className={`${styles.primary} ${styles.big}`} href={`/learning/exercises/${continueAt.exercise.id}`}>{finished ? "Review from the start" : started ? `Continue · ${continueAt.chapter.title}, Ex. ${continueAt.exercise.number}` : "Start studying"} →</Link>}
    </header>
    <section aria-label="Material progress" className={`${styles.card} ${styles.overall}`}><div><strong>{done}</strong><span>of {total} exercises solved</span></div><LearningProgress completed={done} total={total}/><span className={styles.meta}>{total ? (done / total * 100).toFixed(1) : 0}% done</span></section>
    <div className={styles.heading}><h2>Chapters</h2><StatusLegend/></div>
    {!chapters.length && <p className={styles.subtitle}>No chapters yet.</p>}
    <div className={styles.chapterGrid}>{chapters.map(({ chapter, done, total, next, status }, index) =>
      <article id={`chapter-${chapter.id}`} key={chapter.id} className={`${styles.card} ${styles.chapterCard} ${status === "done" ? styles.chapterDone : ""}`}>
        <div className={styles.chapterTop}><span className={styles.icon}>{status === "done" ? "✓" : index + 1}</span><div className={styles.chapterInfo}><h3><Link href={`/learning/chapters/${chapter.id}`}>{chapter.title}</Link></h3><p className={styles.meta}><span>{total} exercises</span><span>{statusLabels[status]}</span></p></div></div>
        <div className={styles.miniMap} aria-hidden="true">{chapter.exercises.map(exercise => <span key={exercise.id} className={styles[exerciseStatus(exercise)]} title={`${exercise.number}. ${exercise.title}`}/>)}</div>
        <LearningProgress completed={done} total={total}/>
        <div className={styles.actions}>{next && <Link className={styles.primary} href={`/learning/exercises/${next.id}`}>{status === "done" ? "Review chapter" : done ? `Continue · Ex. ${next.number}` : "Start chapter"}</Link>}<Link className={styles.button} href={`/learning/chapters/${chapter.id}`}>Open chapter</Link></div>
      </article>)}</div>
    {editable && <><details className={styles.accordion}><summary>＋ Add chapter</summary><ContentForm kind="chapter" label="Create chapter" initial={{ materialId: id, order: material.chapters.length }} /></details>
      <details id="edit-material" className={styles.accordion}><summary>Edit material</summary><ContentForm kind="material" label="Save material" initial={{ id, title: material.title, edition: material.edition, expectedRevision: material.revision }} /></details></>}
  </main>;
}
