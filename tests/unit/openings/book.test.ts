import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildOpeningBook, serializeOpeningBook, type OpeningSource } from "@/lib/openings/build";

const read = (file: string): OpeningSource => ({ file, text: readFileSync(new URL(`../../../data/openings/${file}`, import.meta.url), "utf8") });
const tsv = (file: string, ...rows: string[]): OpeningSource => ({ file, text: ["eco\tname\tpgn", ...rows].join("\n") });

describe("the committed opening book", () => {
  // Replays every line of the data, so an illegal line fails here as it fails the build.
  const built = buildOpeningBook(["a", "b", "c", "d", "e"].map(volume => read(`${volume}.tsv`)), read("overrides.tsv"));

  it("is what the data in data/openings builds (run npm run openings:build after editing it)", () => {
    expect(readFileSync(new URL("../../../lib/openings/eco.json", import.meta.url), "utf8")).toBe(serializeOpeningBook(built));
  });

  it("names positions by their first four FEN fields", () => {
    expect(Object.keys(built).length).toBeGreaterThan(3500);
    expect(built["rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -"]).toEqual({ eco: "B00", name: "King's Pawn Game" });
    expect(built["rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq -"]).toEqual({ eco: "B90", name: "Sicilian Defense: Najdorf Variation" });
    expect(Object.keys(built).every(key => key.split(" ").length === 4)).toBe(true);
  });
});

describe("buildOpeningBook", () => {
  const e4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -";

  it("stops on a line that is not legal chess, naming the file and line", () => {
    expect(() => buildOpeningBook([tsv("x.tsv", "B00\tKing's Pawn Game\t1. e4", "B00\tBroken\t1. e4 e5 2. Ke3")])).toThrow(/^x\.tsv:3: "1\. e4 e5 2\. Ke3" does not replay/);
    expect(() => buildOpeningBook([tsv("x.tsv", "B00\t\t1. e4")])).toThrow("x.tsv:2");
    expect(() => buildOpeningBook([{ file: "x.tsv", text: "eco\tname\n" }])).toThrow("columns");
  });

  it("lets the longer of two lines name a shared position, and the first of two equally long ones", () => {
    const short = "A00\tShort\t1. e4", long = "A01\tLong\t1. Nf3 Nf6 2. Ng1 Ng8 3. e4", other = "A02\tOther short\t1. e4";
    expect(buildOpeningBook([tsv("x.tsv", short, long, other)])[e4]).toEqual({ eco: "A01", name: "Long" });
    expect(buildOpeningBook([tsv("x.tsv", long, other, short)])[e4]).toEqual({ eco: "A01", name: "Long" });
    expect(buildOpeningBook([tsv("x.tsv", short, other)])[e4]).toEqual({ eco: "A00", name: "Short" });
    expect(buildOpeningBook([tsv("x.tsv", other), tsv("y.tsv", short)])[e4]).toEqual({ eco: "A02", name: "Other short" });
  });

  it("lets our overrides rename a position and add new ones", () => {
    const overrides: OpeningSource = { file: "overrides.tsv", text: "eco\tpgn\tname\nB00\t1. e4\tOur King's Pawn\nA00\t1. a3 a6\tOur Mirror" };
    const book = buildOpeningBook([tsv("x.tsv", "B00\tKing's Pawn Game\t1. Nf3 Nf6 2. Ng1 Ng8 3. e4", "A00\tAnderssen's Opening\t1. a3")], overrides);
    expect(book[e4]).toEqual({ eco: "B00", name: "Our King's Pawn" });
    expect(Object.values(book).map(entry => entry.name).sort()).toEqual(["Anderssen's Opening", "Our King's Pawn", "Our Mirror"]);
  });

  it("writes the same file for the same data in any order", () => {
    const rows = ["B00\tKing's Pawn Game\t1. e4", "A00\tAnderssen's Opening\t1. a3", "D00\tQueen's Pawn Game\t1. d4"];
    expect(serializeOpeningBook(buildOpeningBook([tsv("x.tsv", ...rows)]))).toBe(serializeOpeningBook(buildOpeningBook([tsv("x.tsv", ...[...rows].reverse())])));
  });
});
