import { expect, it } from "vitest";
import { summarizeOpeningFamilies, totalRecord, type OpeningResultRow } from "@/lib/openings/overview";

const game = (openingFamily: string | null, userColor: "WHITE" | "BLACK", result: string): OpeningResultRow => ({ openingFamily, userColor, result });

it("counts wins, draws and losses for each colour from the owner's side", () => {
  const [sicilian] = summarizeOpeningFamilies([
    game("Sicilian Defense", "WHITE", "1-0"), game("Sicilian Defense", "WHITE", "0-1"), game("Sicilian Defense", "WHITE", "1/2-1/2"),
    game("Sicilian Defense", "BLACK", "0-1"), game("Sicilian Defense", "BLACK", "0-1"), game("Sicilian Defense", "BLACK", "1-0"),
  ]);
  expect(sicilian).toEqual({ family: "Sicilian Defense", games: 6, white: { wins: 1, draws: 1, losses: 1 }, black: { wins: 2, draws: 0, losses: 1 }, score: 3.5 / 6 * 100 });
  expect(totalRecord(sicilian)).toEqual({ wins: 3, draws: 1, losses: 2 });
});

it("counts an unfinished game as a game but leaves it out of the results and the score", () => {
  const [italian, french] = summarizeOpeningFamilies([
    game("Italian Game", "WHITE", "1-0"), game("Italian Game", "WHITE", "*"), game("Italian Game", "BLACK", "*"), game("French Defense", "BLACK", "*"),
  ]);
  expect(italian).toEqual({ family: "Italian Game", games: 3, white: { wins: 1, draws: 0, losses: 0 }, black: { wins: 0, draws: 0, losses: 0 }, score: 100 });
  expect(french).toMatchObject({ family: "French Defense", games: 1, score: null });
});

it("lists the most played family first and the games without an opening name last", () => {
  const families = summarizeOpeningFamilies([
    game(null, "WHITE", "1-0"), game(null, "WHITE", "1-0"), game(null, "BLACK", "1-0"),
    game("Ruy Lopez", "WHITE", "1-0"), game("Caro-Kann Defense", "BLACK", "1/2-1/2"), game("Caro-Kann Defense", "BLACK", "0-1"), game("Alekhine Defense", "BLACK", "1-0"),
  ]);
  expect(families.map(({ family, games }) => [family, games])).toEqual([["Caro-Kann Defense", 2], ["Alekhine Defense", 1], ["Ruy Lopez", 1], [null, 3]]);
  expect(families[0].score).toBe(75);
  expect(summarizeOpeningFamilies([])).toEqual([]);
});
