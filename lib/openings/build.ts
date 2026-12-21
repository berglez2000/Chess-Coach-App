import { Chess } from "chess.js";
import { positionKey } from "./epd";

export interface OpeningBookEntry { eco: string; name: string }
export type OpeningBook = Record<string, OpeningBookEntry>;
/** One TSV file: its name, for error messages, and its text. */
export interface OpeningSource { file: string; text: string }

interface Line extends OpeningBookEntry { pgn: string; where: string }

function lines({ file, text }: OpeningSource): Line[] {
  const rows = text.replace(/^﻿/, "").split(/\r?\n/);
  const columns = rows[0].split("\t");
  const [eco, name, pgn] = ["eco", "name", "pgn"].map(column => columns.indexOf(column));
  if (eco === -1 || name === -1 || pgn === -1) throw new Error(`${file}: the first line must name the columns eco, name and pgn.`);
  return rows.flatMap((row, index) => {
    if (index === 0 || !row.trim()) return [];
    const cells = row.split("\t");
    const line = { eco: cells[eco]?.trim(), name: cells[name]?.trim(), pgn: cells[pgn]?.trim(), where: `${file}:${index + 1}` };
    if (!line.eco || !line.name || !line.pgn) throw new Error(`${line.where}: eco, name and pgn are all required.`);
    if (!/^[A-E]\d{2}$/.test(line.eco)) throw new Error(`${line.where}: "${line.eco}" is not an ECO code.`);
    return [line as Line];
  });
}

/** The position a line ends in and its length in half-moves. An illegal line stops the build. */
function replay(line: Line): { key: string; plies: number } {
  const chess = new Chess();
  try {
    chess.loadPgn(line.pgn, { strict: true });
  } catch (error) {
    throw new Error(`${line.where}: "${line.pgn}" does not replay (${error instanceof Error ? error.message : "unknown error"}).`);
  }
  const plies = chess.history().length;
  if (plies === 0) throw new Error(`${line.where}: "${line.pgn}" has no moves.`);
  return { key: positionKey(chess.fen()), plies };
}

/**
 * Our opening book: the name and ECO code of every position a line of the source data ends in.
 * When two lines end in the same position the longer one names it, and of equally long lines the first.
 * Lines from the overrides file replace whatever the base data says about their position.
 */
export function buildOpeningBook(sources: OpeningSource[], overrides?: OpeningSource): OpeningBook {
  const named = new Map<string, OpeningBookEntry & { plies: number }>();
  for (const line of sources.flatMap(lines)) {
    const { key, plies } = replay(line);
    const current = named.get(key);
    if (!current || plies > current.plies) named.set(key, { eco: line.eco, name: line.name, plies });
  }
  for (const line of overrides ? lines(overrides) : []) {
    const { key, plies } = replay(line);
    named.set(key, { eco: line.eco, name: line.name, plies });
  }
  // Sorted, so rebuilding from the same data always writes the same file.
  return Object.fromEntries([...named].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, { eco, name }]) => [key, { eco, name }]));
}

/** One position per line keeps the diff of a rename or an added line readable. */
export function serializeOpeningBook(book: OpeningBook): string {
  return `{\n${Object.entries(book).map(([key, entry]) => `${JSON.stringify(key)}:${JSON.stringify(entry)}`).join(",\n")}\n}\n`;
}
