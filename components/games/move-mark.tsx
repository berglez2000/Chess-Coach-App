import type { ReviewMark } from "@/lib/analysis/marks";

/** A review mark, the coach's own pick of a move worth remembering, or a puzzle verdict. */
export type DisplayMark = ReviewMark | "highlight" | "correct" | "incorrect";

export const MARKS: Record<DisplayMark, { symbol: string; label: string; phrase: string; color: string }> = {
  best: { symbol: "★", label: "Best", phrase: "is best", color: "var(--quality-good)" },
  excellent: { symbol: "✓", label: "Excellent", phrase: "is excellent", color: "var(--quality-good)" },
  good: { symbol: "✓", label: "Good", phrase: "is good", color: "var(--mark-good)" },
  inaccuracy: { symbol: "?!", label: "Inaccuracy", phrase: "is an inaccuracy", color: "var(--quality-inaccuracy)" },
  mistake: { symbol: "?", label: "Mistake", phrase: "is a mistake", color: "var(--quality-mistake)" },
  blunder: { symbol: "??", label: "Blunder", phrase: "is a blunder", color: "var(--quality-blunder)" },
  highlight: { symbol: "!", label: "Positive highlight", phrase: "is a highlight", color: "var(--status-info)" },
  correct: { symbol: "✓", label: "Correct", phrase: "is correct", color: "var(--quality-good)" },
  incorrect: { symbol: "✗", label: "Incorrect", phrase: "is incorrect", color: "var(--status-error)" },
};

const sizes = {
  /** Beside a move in the move list. */
  small: "size-[18px] text-[10px]",
  /** Beside the coach's verdict. */
  medium: "size-6 text-xs",
  /** On the board; scales with the nearest size container (the square). */
  board: "size-[max(40cqw,20px)] text-[length:max(22cqw,11px)] ring-2 ring-[var(--bg)] shadow-[0_2px_6px_rgb(0_0_0/0.55)]",
};

export function MoveMark({ mark, size = "small" }: { mark: DisplayMark; size?: keyof typeof sizes }) {
  const { symbol, label, color } = MARKS[mark];
  return <span title={label} aria-label={label} style={{ backgroundColor: color }}
    className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold leading-none text-[var(--bg)] ${sizes[size]}`}>
    <span aria-hidden="true">{symbol}</span>
  </span>;
}
