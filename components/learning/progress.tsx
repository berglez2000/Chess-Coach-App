import styles from "./learning.module.css";
export function LearningProgress({ completed, total }: { completed: number; total: number }) {
  return <div className={styles.progress}><div className={styles.track} role="progressbar" aria-label="Exercises completed" aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={completed}><div className={styles.fill} style={{ width: `${total ? completed / total * 100 : 0}%` }} /></div><span>{completed} / {total}</span></div>;
}
/** The colours used for exercise status in chapter maps and tiles. */
export function StatusLegend() {
  return <p className={styles.legend}><span><i className={styles.clean}/>Solved</span><span><i className={styles.assisted}/>Solved with help</span><span><i className={styles.started}/>Attempted</span><span><i className={styles.todo}/>Not started</span></p>;
}
