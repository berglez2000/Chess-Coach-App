"use client";

import { Fragment, useEffect, useRef } from "react";
import type { ParsedGameMove } from "@/types/game";
import type { LineStep } from "@/lib/analysis/lines";
import { isError, type ReviewMark } from "@/lib/analysis/marks";
import { MARKS, MoveMark } from "./move-mark";

type ReviewMove = ParsedGameMove & { positiveHighlight?: boolean; pgnAnnotation?: string };

/** An engine line being stepped through: shown indented under the game move it branches from. */
export interface MoveListLine {
  title: string;
  steps: LineStep[];
  /** Steps played so far; 0 is the position the line starts from. */
  index: number;
  /** Where the line's numbering starts when it does not begin with the selected move itself. */
  start?: { number: number; white: boolean };
  onStep: (index: number) => void;
}

export function MoveList({ moves, marks = [], notes = {}, selectedPly, onSelect, line, className = "" }: {
  moves: ReviewMove[];
  /** The review mark of each move, by index. */
  marks?: (ReviewMark | null)[];
  /** The owner's own notes by ply; noted moves get a marker. */
  notes?: Record<number, string>;
  selectedPly: number;
  onSelect: (ply: number) => void;
  /** Branches from the selected move. */
  line?: MoveListLine | null;
  className?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const lineRef = useRef<HTMLTableRowElement>(null);
  const lineOpen = Boolean(line);
  useEffect(() => {
    // Scroll only the list: scrollIntoView would also scroll the page away from the board.
    const reveal = () => {
      const list = listRef.current, selected = lineRef.current ?? selectedRef.current;
      if (!list || !selected) return;
      const view = list.getBoundingClientRect(), item = selected.getBoundingClientRect();
      const top = view.top + (list.querySelector("thead")?.offsetHeight ?? 0);
      if (item.top < top) list.scrollTop -= top - item.top;
      else if (item.bottom > view.bottom) list.scrollTop += item.bottom - view.bottom;
    };
    reveal();
    // The list shrinks and grows with the panel above it; keep the selected move in view when it does.
    if (typeof ResizeObserver === "undefined" || !listRef.current) return;
    const observer = new ResizeObserver(reveal);
    observer.observe(listRef.current);
    return () => observer.disconnect();
  }, [selectedPly, lineOpen]);

  const rows = new Map<number, { white?: ReviewMove; black?: ReviewMove }>();
  for (const move of moves) {
    const row = rows.get(move.moveNumber) ?? {};
    row[move.color === "WHITE" ? "white" : "black"] = move;
    rows.set(move.moveNumber, row);
  }
  const selected = moves.find(move => move.ply === selectedPly);
  const start = line?.start ?? (selected ? { number: selected.moveNumber, white: selected.color === "WHITE" } : { number: moves[0]?.moveNumber ?? 1, white: moves[0]?.color !== "BLACK" });
  const lineRow = line && <tr ref={lineRef}>
    <td colSpan={3} className="border-l-2 border-[var(--green)] bg-[var(--surface-2)] py-1.5 pl-3 pr-2">
      <nav aria-label={line.title} className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[13px]">
        {line.steps.map((step, index) => {
          const white = start.white === (index % 2 === 0);
          const moveNumber = start.number + Math.floor((index + (start.white ? 0 : 1)) / 2);
          return <Fragment key={index}>
            {(white || index === 0) && <span className="text-xs tabular-nums text-[var(--fg-3)]">{moveNumber}{white ? "." : "…"}</span>}
            <button type="button" onClick={() => line.onStep(index + 1)} aria-current={line.index === index + 1 ? "step" : undefined}
              className={`rounded px-1.5 py-0.5 font-semibold ${line.index === index + 1 ? "bg-[var(--green)] text-[var(--on-green)]" : "hover:bg-[var(--surface-3)]"}`}>{step.san}</button>
          </Fragment>;
        })}
      </nav>
    </td>
  </tr>;
  return (
    <div ref={listRef} className={`overflow-y-auto ${className}`}>
      <table className="w-full table-fixed text-left text-sm">
        <caption className="sr-only">Game moves</caption>
        <thead className="sr-only">
          <tr><th scope="col">Move</th><th scope="col">White</th><th scope="col">Black</th></tr>
        </thead>
        <tbody>
          {/* A line from the starting position has no game move to sit under. */}
          {!selected && lineRow}
          {[...rows].map(([number, row]) => (
            <Fragment key={number}>
              <tr className="odd:bg-[var(--surface-2)]/40">
                <th scope="row" className="w-11 py-0.5 pl-3 pr-1 text-xs font-normal tabular-nums text-[var(--fg-3)]">{number}.</th>
                {(["white", "black"] as const).map((side) => {
                  const move = row[side];
                  if (!move) return <td key={side} className="px-1 py-0.5"><span className="px-2 text-[var(--fg-3)]" aria-label="No move">—</span></td>;
                  const mark = marks[move.ply - 1] ?? null;
                  const shown = isError(mark) ? mark : move.positiveHighlight ? "highlight" : null;
                  const current = selectedPly === move.ply;
                  return <td key={side} className="px-1 py-0.5">
                    <button type="button" ref={current ? selectedRef : undefined} onClick={() => onSelect(move.ply)}
                      aria-label={`${number}. ${side === "white" ? "White" : "Black"} ${move.san}${move.pgnAnnotation ?? ""}${mark ? ` — ${mark}` : ""}${move.positiveHighlight ? " — Positive highlight" : ""}${notes[move.ply] ? " — Has your note" : ""}`}
                      aria-current={current ? "step" : undefined}
                      style={shown && !current ? { color: MARKS[shown].color } : undefined}
                      className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 ${current ? (lineOpen ? "bg-[var(--surface-3)] text-[var(--fg)]" : "bg-[var(--green)] text-[var(--on-green)]") : "hover:bg-[var(--surface-3)]"}`}>
                      {shown && <MoveMark mark={shown} />}
                      <span className="truncate">{move.san}{move.pgnAnnotation && <span className="font-mono" title="Annotation from the PGN">{move.pgnAnnotation}</span>}</span>
                      {notes[move.ply] && <span aria-hidden="true" title="Has your note">✎</span>}
                    </button>
                  </td>;
                })}
              </tr>
              {selected?.moveNumber === number && lineRow}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
