import { DEFAULT_POSITION } from "chess.js";
// About 500 KB of positions. Server code only: importing this from a client component would ship the whole book to the browser.
import book from "./eco.json";
import type { OpeningBook } from "./build";
import { positionKey } from "./epd";
import { openingFamily } from "./family";

export interface OpeningClassification {
  eco: string;
  name: string;
  family: string;
  /** The half-move after which this position stood on the board. */
  ply: number;
}

const openings: OpeningBook = book;
const START = positionKey(DEFAULT_POSITION);
/** Opening names are looked for in the first 40 half-moves only. */
const MAX_PLIES = 40;
/** After this many half-moves in a row outside the book, the game is taken to have left it for good. */
const MAX_MISSES = 12;

/**
 * Our name for the position after each half-move, or null where the book does not know the position.
 * Positions are matched, not move orders, so a transposition gets the name of the line it reaches.
 * A game from a custom starting position has no opening.
 */
export function openingNamesByPly(initialFen: string, fensAfter: string[]): (OpeningClassification | null)[] {
  const names: (OpeningClassification | null)[] = fensAfter.map(() => null);
  if (positionKey(initialFen) !== START) return names;
  let misses = 0;
  for (let index = 0; index < Math.min(fensAfter.length, MAX_PLIES) && misses < MAX_MISSES; index++) {
    const key = positionKey(fensAfter[index]);
    const entry = Object.hasOwn(openings, key) ? openings[key] : undefined;
    if (!entry) { misses++; continue; }
    misses = 0;
    names[index] = { eco: entry.eco, name: entry.name, family: openingFamily(entry.name), ply: index + 1 };
  }
  return names;
}

/** The opening of a game: the deepest position the book has a name for. */
export function classifyOpening(initialFen: string, fensAfter: string[]): OpeningClassification | null {
  return openingNamesByPly(initialFen, fensAfter).findLast(name => name !== null) ?? null;
}
