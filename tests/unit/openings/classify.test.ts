import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { classifyOpening, openingNamesByPly } from "@/lib/openings/classify";
import { openingFamily } from "@/lib/openings/family";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const NAJDORF = "1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6";
/** The position after every half-move of a game from the normal starting position. */
function fensAfter(pgn: string): string[] {
  const chess = new Chess();
  chess.loadPgn(pgn);
  return chess.history({ verbose: true }).map(move => move.after);
}
// A position no opening line ends in.
const OFF_BOOK = "4k3/8/8/8/8/8/8/R3K3 w Q - 0 1";

describe("classifyOpening", () => {
  it("names the Najdorf from its moves", () => {
    expect(classifyOpening(START, fensAfter(NAJDORF))).toEqual({ eco: "B90", name: "Sicilian Defense: Najdorf Variation", family: "Sicilian Defense", ply: 10 });
  });

  it("gives a transposition the name of the position it reaches", () => {
    const transposed = fensAfter("1. Nf3 c5 2. e4 d6 3. Nc3 a6 4. d4 cxd4 5. Nxd4 Nf6");
    expect(transposed.at(-1)).not.toBe(fensAfter(NAJDORF).at(-1)); // The move counters differ; the position does not.
    expect(classifyOpening(START, transposed)).toEqual(classifyOpening(START, fensAfter(NAJDORF)));
  });

  it("keeps the deepest name once the game leaves the book", () => {
    const game = fensAfter(`${NAJDORF} 6. h4 h5 7. Rh3 Rh7 8. Rh1 Rh8 9. a4 b6`);
    expect(classifyOpening(START, game)).toMatchObject({ eco: "B90", name: "Sicilian Defense: Najdorf Variation", ply: 10 });
  });

  it("does not name a game from a custom starting position", () => {
    expect(classifyOpening("r3k3/3q4/8/8/8/8/3Q4/R3K3 w - - 0 1", ["r3k3/3Q4/8/8/8/8/8/R3K3 b - - 0 1"])).toBeNull();
    // Even when it then reaches a book position.
    expect(classifyOpening("rnbqkbnr/pppppppp/8/8/8/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1", fensAfter("1. e4").slice(0, 1))).toBeNull();
    expect(openingNamesByPly(OFF_BOOK, fensAfter(NAJDORF))).toEqual(Array(10).fill(null));
  });

  it("names a rare first move", () => {
    expect(classifyOpening(START, fensAfter("1. a3"))).toEqual({ eco: "A00", name: "Anderssen's Opening", family: "Anderssen's Opening", ply: 1 });
  });

  it("returns null without moves", () => {
    expect(classifyOpening(START, [])).toBeNull();
  });

  it("reads an en passant square that no pawn can capture on as none", () => {
    // Written by tools that name the square after every double pawn push.
    expect(classifyOpening(START, ["rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"])).toMatchObject({ eco: "B00", name: "King's Pawn Game" });
  });

  it("stops looking after twelve half-moves in a row outside the book", () => {
    const najdorf = fensAfter(NAJDORF).at(-1)!;
    expect(classifyOpening(START, [...Array(11).fill(OFF_BOOK), najdorf])).toMatchObject({ eco: "B90", ply: 12 });
    expect(classifyOpening(START, [...Array(12).fill(OFF_BOOK), najdorf])).toBeNull();
  });

  it("looks no further than the first forty half-moves", () => {
    const [e4] = fensAfter("1. e4"), najdorf = fensAfter(NAJDORF).at(-1)!;
    const forty = Array.from({ length: 40 }, (_, index) => index % 2 ? OFF_BOOK : e4);
    expect(classifyOpening(START, [...forty.slice(0, 39), najdorf])).toMatchObject({ eco: "B90", ply: 40 });
    expect(classifyOpening(START, [...forty, najdorf])).toMatchObject({ name: "King's Pawn Game", ply: 39 });
  });
});

describe("openingNamesByPly", () => {
  it("names each position the book knows and leaves the others empty", () => {
    const names = openingNamesByPly(START, fensAfter(`${NAJDORF} 6. h4 h5`));
    expect(names.map(name => name?.name ?? null)).toEqual([
      "King's Pawn Game", "Sicilian Defense", "Sicilian Defense", "Sicilian Defense: Modern Variations", "Sicilian Defense", "Sicilian Defense",
      null, "Sicilian Defense: Modern Variations, Main Line", null, "Sicilian Defense: Najdorf Variation", null, null,
    ]);
    expect(names[1]).toEqual({ eco: "B20", name: "Sicilian Defense", family: "Sicilian Defense", ply: 2 });
  });
});

describe("openingFamily", () => {
  it("is the name before the first colon", () => {
    expect(openingFamily("Sicilian Defense: Najdorf Variation, English Attack")).toBe("Sicilian Defense");
    expect(openingFamily("Queen's Gambit Declined: Semi-Slav: Meran Variation")).toBe("Queen's Gambit Declined");
  });

  it("is the whole name when there is no colon", () => {
    expect(openingFamily("Ruy Lopez")).toBe("Ruy Lopez");
  });
});
