import { describe, expect, it } from "vitest";
import { reviewMark, type ReviewMark } from "@/lib/analysis/marks";
import type { ReviewAnalysis } from "@/lib/analysis/review";
import { bookMoment, moveVerdict, type VerdictInput } from "@/lib/analysis/verdict";
import type { NormalizedEvaluation } from "@/types/analysis";

const cp = (value: number): NormalizedEvaluation => ({ perspective: "WHITE", score: { kind: "cp", value, bound: "exact" }, depth: 12, pv: [] });
const mate = (winner: "WHITE" | "BLACK", value: number): NormalizedEvaluation => ({ perspective: "WHITE", score: { kind: "mate", value: winner === "WHITE" ? value : -value, winner, bound: "exact" }, depth: 12, pv: [] });

type Options = Partial<Pick<ReviewAnalysis, "reason" | "bestMoveSan">> & Partial<Omit<VerdictInput, "move" | "mark">> & { san?: string; ply?: number; color?: "WHITE" | "BLACK"; clockSeconds?: number };
/** The verdict on a move that took the evaluation from `before` to `after`, marked the way the review marks it. */
function say(before: NormalizedEvaluation | null, after: NormalizedEvaluation | null, { san = "e5", ply = 1, color = "WHITE", clockSeconds, reason = "cp_loss", bestMoveSan = "Nc3", ...rest }: Options = {}) {
  const analysis: ReviewAnalysis = { before, after, quality: "normal", reason, cpLoss: 0, bestMoveSan, pvSan: [], runId: "run", analyzedAt: "2026-01-01T00:00:00.000Z" };
  const move = { ply, san, color, analysis, clockSeconds };
  return moveVerdict({ move, mark: reviewMark(move), userColor: "WHITE", ...rest });
}

describe("plain verdicts", () => {
  it("words the same mark three ways, so neither the next move nor the same player's next move repeats it", () => {
    const lines = [1, 2, 3, 4].map(ply => say(cp(30), cp(25), { ply }));
    expect(lines).toEqual(["Almost as good as the engine’s Nc3.", "Very close to the engine’s Nc3.", "The engine chose Nc3, but there is little in it.", "Almost as good as the engine’s Nc3."]);
    expect(say(cp(30), cp(25), { san: "Nc3" })).toBe("The engine would have played this too.");
    expect(say(cp(30), cp(25), { san: "Nc3", ply: 3 })).toBe("Exactly the move the engine wanted.");
    expect(say(cp(100), cp(30), { ply: 2 })).toBe("A small slip. Nc3 was more accurate.");
    expect(say(cp(30), cp(25), { bestMoveSan: null })).toBe("Almost as good as the engine’s choice.");
  });

  it("says nothing about a move without a mark", () => {
    expect(say(cp(0), null)).toBe("");
    expect(moveVerdict({ move: { ply: 1, color: "WHITE" }, mark: null, userColor: "WHITE" })).toBe("");
  });
});

describe("board facts and forced mates", () => {
  it("names a checkmate, an only move and a mate that is found or kept", () => {
    expect(say(null, mate("WHITE", 0), { san: "Qh7#", reason: "checkmate", bestMoveSan: null })).toBe("Checkmate. The game ends here.");
    expect(say(cp(-300), cp(-900), { reason: "forced", bestMoveSan: null })).toBe("The only legal move.");
    expect(say(cp(500), mate("WHITE", 3), { reason: "mate_found" })).toBe("This forces checkmate in 3.");
    expect(say(mate("BLACK", 4), mate("BLACK", 3), { color: "BLACK", reason: "mate_retained" })).toBe("This keeps the forced checkmate, now in 3.");
    expect(say(mate("BLACK", 3), mate("BLACK", 2), { reason: "already_losing_mate" })).toBe("Checkmate was already forced. Nothing saves the position.");
  });

  it("tells a missed mate that still wins from one that throws the game away", () => {
    expect(say(mate("WHITE", 2), cp(0), { reason: "mate_missed", bestMoveSan: "Qh7+" })).toBe("This lets a forced checkmate slip. Qh7+ forced checkmate in 2.");
    expect(say(mate("WHITE", 1), cp(0), { reason: "mate_missed", bestMoveSan: "Qh7#" })).toBe("This lets a forced checkmate slip. Qh7# was checkmate.");
    expect(say(mate("WHITE", 3), cp(900), { reason: "mate_missed", bestMoveSan: "Qh7+" })).toBe("Still winning, but Qh7+ forced checkmate in 3.");
    expect(say(mate("WHITE", 3), cp(0), { reason: "mate_missed", bestMoveSan: null })).toBe("This lets a forced checkmate in 3 slip.");
    // The engine's own move cannot be compared with itself, whatever its two searches said.
    expect(say(mate("WHITE", 3), cp(900), { san: "Qh7+", reason: "mate_missed", bestMoveSan: "Qh7+" })).toBe("The engine would have played this too.");
  });

  it("names the mate a move allows and a slip that changes nothing", () => {
    expect(say(cp(0), mate("BLACK", 2), { reason: "mate_allowed", bestMoveSan: "Kh1", reply: "Qxf2+" })).toBe("This allows a forced checkmate in 2, starting with Qxf2+. Kh1 was the move.");
    expect(say(cp(-950), mate("BLACK", 5), { reason: "mate_allowed" })).toBe("The position was already lost, and now checkmate is forced in 5.");
    expect(say(cp(950), cp(820), { reason: "overwhelming_position" })).toBe("Not the most precise, but still winning. Nc3 was stronger.");
    expect(say(cp(950), cp(820), { san: "Kg8", bestMoveSan: "Kg8", reason: "overwhelming_position" })).toBe("The engine would have played this too.");
    expect(say(cp(820), cp(950), { color: "BLACK", reason: "overwhelming_position" })).toBe("The position was lost either way. Nc3 held out longer.");
  });
});

describe("the opening", () => {
  const names = (...values: (string | undefined)[]) => values.map(openingName => ({ openingName }));

  it("finds where a move stands against the book", () => {
    const moves = names("King's Pawn Game", "King's Pawn Game", "King's Knight Opening", undefined, undefined);
    expect(moves.map((_, index) => bookMoment(moves, index))).toEqual([
      { kind: "named", name: "King's Pawn Game" }, { kind: "continues", name: "King's Pawn Game" },
      { kind: "named", name: "King's Knight Opening" }, { kind: "left", name: "King's Knight Opening" }, null,
    ]);
    // A position the book skips on the way to one it knows is not the end of the book.
    expect(bookMoment(names("Italian Game", undefined, "Italian Game: Giuoco Piano"), 1)).toBeNull();
    expect(bookMoment(names(undefined, undefined), 0)).toBeNull();
    // Past the book's reach the game did not leave it.
    expect(bookMoment([...names(...Array.from({ length: 40 }, () => "Ruy Lopez")), {}], 40)).toBeNull();
  });

  it("names the opening instead of comparing a book move with the engine", () => {
    const french = "French Defense: Advance Variation";
    expect(say(cp(30), cp(25), { book: { kind: "named", name: french } })).toBe(`Book move. This is the ${french}.`);
    expect(say(cp(30), cp(25), { ply: 5, book: { kind: "named", name: french } })).toBe(`Known theory. This is the ${french}.`);
    expect(say(cp(30), cp(25), { san: "Nc3", ply: 2, book: { kind: "continues", name: french } })).toBe(`Still theory in the ${french}.`);
    expect(say(cp(30), cp(-40), { book: { kind: "named", name: "King's Gambit" }, bestMoveSan: "Nf3" })).toBe("This is the King's Gambit, a line the engine does not like. Nf3 was its choice.");
  });

  it("says where the book ends, unless a serious error is the bigger news", () => {
    const book = { kind: "left", name: "Italian Game" } as const;
    expect(say(cp(30), cp(25), { book, bestMoveSan: "c3" })).toBe("This leaves the book of the Italian Game. The engine preferred c3.");
    expect(say(cp(30), cp(25), { book, san: "c3", bestMoveSan: "c3" })).toBe("This leaves the book of the Italian Game. The engine would have played it too.");
    expect(say(cp(100), cp(30), { book, bestMoveSan: "c3" })).toBe("This leaves the book of the Italian Game. c3 was more accurate.");
    expect(say(cp(0), cp(-400), { book, bestMoveSan: "c3", reply: "Bxf2+" })).toBe("This allows Bxf2+ and turns a level position into a losing one. c3 kept the game level.");
  });
});

describe("errors", () => {
  it("says what a serious error allows and what it cost", () => {
    expect(say(cp(400), cp(-400), { reply: "Bxf6", bestMoveSan: "Nd5" })).toBe("This allows Bxf6 and turns a winning position into a losing one. Nd5 kept the advantage.");
    expect(say(cp(-400), cp(400), { color: "BLACK", reply: "Rxe8+", bestMoveSan: "Nd5" })).toBe("This allows Rxe8+ and turns a winning position into a losing one. Nd5 kept the advantage.");
    expect(say(cp(400), cp(0), { reply: "Nf6" })).toBe("This throws away a winning position. Nc3 kept the advantage.");
    expect(say(cp(150), cp(-150), { reply: "Nf6" })).toBe("This hands the advantage to the other side. Nc3 kept the advantage.");
    expect(say(cp(-150), cp(-500), { reply: "Nf6" })).toBe("This makes a difficult position lost. Nc3 held on better.");
    expect(say(cp(50), cp(-75), { reply: "Qxd4", bestMoveSan: null })).toBe("This allows Qxd4.");
  });

  it("keeps the plain sentence for a quiet reply that changes no standing, and for an inaccuracy", () => {
    expect(say(cp(50), cp(-75), { reply: "e5", bestMoveSan: "d4" })).toBe("d4 was clearly better.");
    expect(say(cp(100), cp(30), { reply: "Bxf6" })).toBe("Nc3 was more accurate.");
  });

  it("notices a chance the opponent's error gave, taken or missed", () => {
    const missed = { previousMark: "blunder" as ReviewMark, bestMoveSan: "Nxe5" };
    expect(say(cp(400), cp(0), missed)).toBe("You missed a chance here. Nxe5 punished your opponent’s last move.");
    expect(say(cp(400), cp(0), { ...missed, userColor: "BLACK" })).toBe("Your opponent missed a chance here. Nxe5 punished your last move.");
    // Ending up worse is more than a missed chance.
    expect(say(cp(400), cp(-400), { ...missed, reply: "Qxd1+" })).toBe("This allows Qxd1+ and turns a winning position into a losing one. Nxe5 kept the advantage.");
    expect(say(cp(400), cp(400), { previousMark: "mistake", san: "Nxe5", bestMoveSan: "Nxe5" })).toBe("This punishes the last move. The engine would have played it too.");
    expect(say(cp(400), cp(390), { previousMark: "mistake", bestMoveSan: "Nxe5" })).toBe("This punishes the last move. Almost as good as the engine’s Nxe5.");
    // The opponent slipped but is still on top: nothing was punished.
    expect(say(cp(-400), cp(-400), { previousMark: "mistake", san: "Nxe5", bestMoveSan: "Nxe5" })).toBe("The engine would have played this too.");
    expect(say(cp(400), cp(390), { previousMark: "inaccuracy" })).toBe("Almost as good as the engine’s Nc3.");
  });

  it("adds the clock to the player's own serious errors only", () => {
    const blunder = "This throws away a winning position. Nc3 kept the advantage.";
    expect(say(cp(400), cp(0), { spent: 1, clockSeconds: 500, baseSeconds: 600 })).toBe(`${blunder} You played it in 1 s; it deserved a longer look.`);
    expect(say(cp(400), cp(0), { spent: 0.4, clockSeconds: 500 })).toBe(`${blunder} You played it at once; it deserved a longer look.`);
    expect(say(cp(400), cp(0), { spent: 9, clockSeconds: 12.7, baseSeconds: 600 })).toBe(`${blunder} You had only 12 s left on the clock.`);
    expect(say(cp(400), cp(0), { spent: 9, clockSeconds: 500, baseSeconds: 600 })).toBe(blunder);
    expect(say(cp(400), cp(0), { spent: 1, clockSeconds: 12, userColor: "BLACK" })).toBe(blunder);
    // Bullet: a second a move and a quarter of a minute left are ordinary.
    expect(say(cp(400), cp(0), { spent: 1, clockSeconds: 15, baseSeconds: 60 })).toBe(blunder);
    expect(say(cp(100), cp(30), { spent: 1, clockSeconds: 12 })).toBe("Nc3 was more accurate.");
    expect(say(cp(30), cp(-300), { spent: 1, clockSeconds: 500, book: { kind: "named", name: "King's Gambit" } })).toBe("This is the King's Gambit, a line the engine does not like. Nc3 was its choice.");
  });
});
