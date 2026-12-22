import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { library, practice } from "@/lib/learning/repository";
import { materialOverview } from "@/lib/learning/overview";
import { BoardThumbnail } from "@/components/chess/board-thumbnail";
import { ContentForm } from "@/components/learning/content-form";
import styles from "@/components/learning/learning.module.css";
import { LearningProgress } from "@/components/learning/progress";
import { Icon, type IconName } from "@/components/ui/icon";
const quickLinks: { href: string; title: string; description: string; icon: IconName }[] = [
  { href: "/learning/history", title: "Exercise history", description: "See your past answers and revisions", icon: "history" },
  { href: "/learning/profile", title: "Learning profile", description: "Goals, weaknesses, and study habits", icon: "profile" },
  { href: "/learning/plan", title: "Weekly plan", description: "Your AI-generated study schedule", icon: "plan" },
];
export const dynamic = "force-dynamic";
export const metadata = { title: "Learning library | Chess Coach" };
export default async function LearningPage() {
  const user = await requireUser(); const db = getDb(); const materials = await library(db, user.id);
  const overviews = materials.map(material => ({ material, ...materialOverview(material) }));
  const all = materials.flatMap(m => m.chapters.flatMap(c => c.exercises)).filter(e => e.published);
  const completed = all.filter(e => e.published?.progress[0]?.completedAt);
  const weekStart = new Date(); weekStart.setHours(0, 0, 0, 0); weekStart.setDate(weekStart.getDate() - (weekStart.getDay() + 6) % 7);
  const inProgress = overviews.filter(o => o.started && o.done < o.total).length;
  // Pick up where the learner is: a material already under way, else the first with exercises left.
  const resume = overviews.find(o => o.started && o.done < o.total && o.continueAt) ?? overviews.find(o => o.done < o.total && o.continueAt);
  const resumeFen = resume?.continueAt ? (await practice(db, user.id, resume.continueAt.exercise.id))?.currentFen : undefined;
  return <main id="main-content" className={styles.page}>
    <header className={styles.pageHead}>
      <div><h1>Learning library</h1><p className={styles.subtitle}>Work through your books chapter by chapter, one exercise at a time. Exercise progress is saved separately from PDF reading progress.</p></div>
      <a href="#create-material" className={styles.button}>＋ New material</a>
    </header>
    {resume?.continueAt && <Link href={`/learning/exercises/${resume.continueAt.exercise.id}`} className={styles.resume}>
      {resumeFen && <span className={styles.resumeBoard}><BoardThumbnail fen={resumeFen} whiteBottom={!/ b /.test(resumeFen)} label={`Position of exercise ${resume.continueAt.exercise.number}`} /></span>}
      <span className={styles.resumeBody}>
        <span className={styles.eyebrow}>{resume.started ? "Continue where you left off" : "Start studying"}</span>
        <strong className={styles.resumeTitle}>{resume.continueAt.chapter.title} · Exercise {resume.continueAt.exercise.number}</strong>
        <span className={styles.resumeSub}>{resume.continueAt.exercise.title}</span>
        <span className={styles.resumeSub}>{resume.material.title}</span>
        <LearningProgress completed={resume.done} total={resume.total}/>
        <span className={`${styles.primary} ${styles.big}`}>{resume.started ? "Continue" : "Start"} →</span>
      </span>
    </Link>}
    <div className={styles.layout}><section><div className={styles.heading}><h2>Your materials</h2><span className={styles.meta}>{materials.length} {materials.length === 1 ? "material" : "materials"}</span></div>
      <div className={styles.list}>{!materials.length && <p className={styles.subtitle}>No learning materials yet. Create a material or add the supplied Mate in One sample.</p>}
      {overviews.map(({ material, chapters, done, total, continueAt }) => {
        const finished = total > 0 && done === total;
        return <article key={material.id} className={styles.card}><div className={styles.cardTop}><span className={styles.icon}><Icon name="books" size={22}/></span><div><div className={styles.titleRow}><h2><Link href={`/learning/${material.id}`}>{material.title}</Link></h2><span className={`${styles.badge} ${material.shared ? styles.shared : ""}`}>{material.shared ? "Shared" : "Private"}</span></div><p className={styles.meta}><span>{material.chapters.length} chapters</span><span>{total} exercises</span><span>{total ? Math.round(done / total * 100) : 0}% solved</span>{material.shared && <span>Read-only</span>}</p></div></div>
        <LearningProgress completed={done} total={total}/>
        <nav aria-label={`${material.title} chapters`} className={styles.chapterStrip}>{chapters.map(({ chapter, done, total, status }) =>
          <Link key={chapter.id} href={`/learning/chapters/${chapter.id}`} className={`${styles.segment} ${status === "started" ? styles.started : ""}`} title={`${chapter.title} — ${done}/${total}`} aria-label={`${chapter.title}: ${done} of ${total} solved`}>
            <span style={{ width: `${total ? done / total * 100 : 0}%` }}/>
          </Link>)}
        </nav>
        {continueAt && !finished && <p className={styles.upNext}>Up next: <strong>{continueAt.chapter.title}</strong> · Ex. {continueAt.exercise.number} {continueAt.exercise.title}</p>}
        <div className={styles.actions}>{continueAt && <Link className={styles.primary} href={`/learning/exercises/${continueAt.exercise.id}`}>{finished ? "Review" : done ? `Continue · Ex. ${continueAt.exercise.number}` : "Start"}</Link>}<Link className={styles.button} href={`/learning/${material.id}`}>All chapters</Link>{!material.shared && material.ownerId === user.id && <Link className={styles.button} href={`/learning/${material.id}#edit-material`}>Edit</Link>}</div></article>;
      })}
      <details id="create-material" className={styles.create}><summary>＋ Create a new material<span>Organize your exercises into chapters, add diagrams, and track your progress.</span></summary><ContentForm kind="material" label="Create private material" /></details></div>
    </section><aside className={styles.aside}><section className={styles.card}><h2>Your progress</h2><div className={styles.stat}><strong>{completed.filter(e => new Date(e.published!.progress[0].completedAt!) >= weekStart).length}</strong><span>solved this week</span></div><div className={styles.stat}><strong>{completed.length}</strong><span>solved in total</span></div><div className={styles.stat}><strong>{inProgress}</strong><span>{inProgress === 1 ? "material" : "materials"} in progress</span></div></section>
    <section className={styles.card}><h2>Quick access</h2>{quickLinks.map(link => <Link className={styles.quick} key={link.href} href={link.href}><span className={styles.icon}><Icon name={link.icon}/></span><span><strong>{link.title}</strong><small>{link.description}</small></span></Link>)}</section>
    {!materials.some(m => m.title === "1001 chess exercises for beginners") && <section className={styles.sample}><h2>Try a sample exercise</h2><p>Add a Mate in One sample to explore the exercise practice workflow before creating your own material.</p><ContentForm kind="sample" label="Add Mate in One sample" /></section>}</aside></div>
  </main>;
}
