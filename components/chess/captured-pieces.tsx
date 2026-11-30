import Image from "next/image";
import type { ChessColor } from "@/types/game";
import { CAPTURE_ORDER, material } from "@/lib/chess/material";
import { boardTheme } from "./board-theme";

const names = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen" };

/** The opponent's pieces `color` has captured since `startFen`, and that player's lead in points when ahead. */
export function CapturedPieces({ fen, startFen, color }: { fen: string; startFen?: string; color: ChessColor }) {
  const { captured, advantage } = material(fen, startFen);
  const lead = color === "WHITE" ? advantage : -advantage;
  const taken = CAPTURE_ORDER.filter(piece => captured[color][piece] > 0);
  if (!taken.length && lead <= 0) return null;
  const side = color === "WHITE" ? "White" : "Black";
  const label = [
    taken.length ? `${side} captured ${taken.map(piece => `${captured[color][piece]} ${names[piece]}${captured[color][piece] > 1 ? "s" : ""}`).join(", ")}` : `${side} captured nothing`,
    ...(lead > 0 ? [`ahead by ${lead} ${lead === 1 ? "point" : "points"}`] : []),
  ].join(" · ");
  return <span role="img" aria-label={label} title={label} className="flex shrink-0 items-center gap-1.5">
    {taken.length > 0 && <span className="flex items-center gap-0.5 rounded px-1 py-0.5 sm:gap-1" style={{ backgroundColor: boardTheme.capturedTray }}>
      {taken.map(piece => <span key={piece} className="flex">
        {Array.from({ length: captured[color][piece] }, (_, index) => <Image key={index} src={`/images/${color === "WHITE" ? "b" : "w"}${piece}.png`} alt=""
          width={150} height={150} unoptimized loading="eager" draggable={false} className={`size-4 sm:size-6 ${index ? "-ml-2.5 sm:-ml-3.5" : ""}`} />)}
      </span>)}
    </span>}
    {lead > 0 && <span className="text-xs font-semibold tabular-nums text-[var(--fg-2)] sm:text-sm">+{lead}</span>}
  </span>;
}

/** One player's line beside a board that has no player details of its own. */
export function PlayerMaterial({ name, ...position }: { name: string; fen: string; startFen?: string; color: ChessColor }) {
  return <div role="group" className="flex min-h-7 min-w-0 items-center gap-2 text-[13px]" aria-label={`${position.color === "WHITE" ? "White" : "Black"} player`}>
    <strong className="truncate">{name}</strong>
    <CapturedPieces {...position} />
  </div>;
}
