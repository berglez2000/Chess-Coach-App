"use client";

import type { PointerEvent } from "react";
import { MARKS, type DisplayMark } from "./move-mark";

/**
 * The game's shape at a glance: White's winning chances after every move, with a dot on each
 * move that went wrong. Click or drag to jump; the arrow keys already step through the game.
 */
export function EvaluationGraph({ chances, dots, selectedPly, label, tall = false, onSelect }: {
  /** White's winning chances in percent for every position, from the start (index 0) to the end. */
  chances: number[];
  dots: { ply: number; mark: DisplayMark }[];
  selectedPly: number;
  /** The selected move in words, for assistive technology. */
  label: string;
  /** The summary gives the graph more room than the strip under the move list. */
  tall?: boolean;
  onSelect: (ply: number) => void;
}) {
  const last = chances.length - 1;
  if (last < 1) return null;
  // Two decimals: browsers shorten longer percentages, which React then reports as a hydration mismatch.
  const x = (ply: number) => (ply / last * 100).toFixed(2);
  const y = (ply: number, margin = 0) => Math.max(margin, Math.min(100 - margin, 100 - chances[ply])).toFixed(2);
  const area = `M0,100 ${chances.map((_, ply) => `L${x(ply)},${y(ply)}`).join(" ")} L100,100 Z`;
  const jump = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width > 0) onSelect(Math.round(Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * last));
  };
  return <div role="slider" tabIndex={0} aria-label="Game timeline" aria-valuemin={0} aria-valuemax={last} aria-valuenow={selectedPly} aria-valuetext={label}
    className={`relative ${tall ? "h-20" : "h-14"} shrink-0 cursor-pointer touch-none overflow-hidden rounded-md bg-[#26262a]`}
    onPointerDown={event => { event.currentTarget.setPointerCapture?.(event.pointerId); jump(event); }}
    onPointerMove={event => { if (event.buttons === 1) jump(event); }}>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden="true">
      <path d={area} fill="#ece6d8" />
      <line x1="0" x2="100" y1="50" y2="50" stroke="rgb(128 128 128 / 0.55)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
    </svg>
    {dots.map(({ ply, mark }) => <span key={ply} aria-hidden="true" className="absolute size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-black/40"
      style={{ left: `${x(ply)}%`, top: `${y(ply, 8)}%`, backgroundColor: MARKS[mark].color }} />)}
    <span aria-hidden="true" className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[var(--green)]" style={{ left: `${x(selectedPly)}%` }} />
  </div>;
}
