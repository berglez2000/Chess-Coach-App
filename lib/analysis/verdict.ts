import type { ChessColor } from "@/types/game";
import type { NormalizedEvaluation } from "@/types/analysis";
import { OPENING_BOOK_PLIES } from "@/lib/openings/family";
import { winPercent } from "./accuracy";
import { isError, type ReviewMark } from "./marks";
import type { ReviewAnalysis } from "./review";

/** Where a move stands against our opening book: it reaches a newly named position, stays in the same opening, or is the first move outside the book. */
export interface BookMoment { kind: "named" | "continues" | "left"; name: string }

export function bookMoment(moves: readonly { openingName?: string }[], index: number): BookMoment | null {
  const name = moves[index]?.openingName;
  const earlier = moves.slice(0, index).findLast(move => move.openingName)?.openingName;
  if (name) return { kind: name === earlier ? "continues" : "named", name };
  // Only the first move after the last named position leaves the book. Past the book's reach nothing is left: the book just ends.
  const last = moves.findLastIndex(move => move.openingName);
  return earlier && index === last + 1 && index < OPENING_BOOK_PLIES ? { kind: "left", name: earlier } : null;
}

export interface VerdictInput {
  move: { ply: number; color: ChessColor; analysis?: ReviewAnalysis | null; /** The mover's clock after the move. */ clockSeconds?: number };
  mark: ReviewMark | null;
  /** The mark of the opponent's move just before this one. */
  previousMark?: ReviewMark | null;
  book?: BookMoment | null;
  /** The engine's answer to the move, in SAN. */
  reply?: string | null;
  userColor: ChessColor;
  /** Seconds the mover spent on the move. */
  spent?: number;
  /** Starting time of the game's time control. */
  baseSeconds?: number;
}

/** The mover's winning chances, in percent, from which a side counts as winning, better, worse and losing: about 3 and 1.1 pawns either way. */
const WINNING = 75, BETTER = 60, WORSE = 40, LOSING = 25;

const serious = (mark: ReviewMark | null | undefined): mark is "mistake" | "blunder" => mark === "mistake" || mark === "blunder";
const mateIn = (evaluation: NormalizedEvaluation | null) => evaluation?.score.kind === "mate" && evaluation.score.value !== 0 ? Math.abs(evaluation.score.value) : null;
const within = (moves: number | null) => moves ? ` in ${moves}` : "";

/** What a serious error did to the mover's game, as the rest of a sentence starting with "This", or null when it changed no standing. */
function swing(before: number, after: number): string | null {
  if (before >= WINNING) return after <= LOSING ? "turns a winning position into a losing one" : after < BETTER ? "throws away a winning position" : "gives away a large part of the advantage";
  if (before >= BETTER) return after <= WORSE ? "hands the advantage to the other side" : after < BETTER ? "gives the advantage away" : null;
  if (before > WORSE) return after <= LOSING ? "turns a level position into a losing one" : after <= WORSE ? "gives the other side the advantage" : null;
  return before > LOSING && after <= LOSING ? "makes a difficult position lost" : null;
}

function verdict({ move, mark, previousMark, book, reply, userColor }: VerdictInput): string {
  const analysis = move.analysis;
  if (!mark || !analysis) return "";
  // A best move is the engine's own, so there is no other move to compare it with.
  const best = mark === "best" ? null : analysis.bestMoveSan;
  // Three wordings a case: stepping through a game, neither the next move nor the same player's next move repeats the last one.
  const pick = (...options: string[]) => options[(move.ply - 1) % options.length];
  const chance = (evaluation: NormalizedEvaluation | null) => evaluation ? (move.color === "WHITE" ? winPercent(evaluation) : 100 - winPercent(evaluation)) : null;
  const before = chance(analysis.before), after = chance(analysis.after);

  // Facts of the board and forced mates come first: they say more than any comparison with the engine.
  if (analysis.reason === "checkmate") return "Checkmate. The game ends here.";
  if (analysis.reason === "forced") return "The only legal move.";
  if (analysis.reason === "mate_found") return `This forces checkmate${within(mateIn(analysis.after))}.`;
  if (analysis.reason === "mate_retained") { const moves = mateIn(analysis.after); return `This keeps the forced checkmate${moves ? `, now in ${moves}` : ""}.`; }
  if (analysis.reason === "already_losing_mate") return "Checkmate was already forced. Nothing saves the position.";
  if (mark !== "best") {
    if (analysis.reason === "mate_missed") {
      const moves = mateIn(analysis.before);
      const mate = best ? (moves === 1 ? `${best} was checkmate` : `${best} forced checkmate${within(moves)}`) : null;
      if (!isError(mark)) return `Still winning, but ${mate ?? `there was a forced checkmate${within(moves)}`}.`;
      return mate ? `This lets a forced checkmate slip. ${mate}.` : `This lets a forced checkmate${within(moves)} slip.`;
    }
    if (analysis.reason === "mate_allowed") {
      const moves = within(mateIn(analysis.after));
      if (!isError(mark)) return `The position was already lost, and now checkmate is forced${moves}.`;
      return `This allows a forced checkmate${moves}${reply ? `, starting with ${reply}` : ""}.${best ? ` ${best} was the move.` : ""}`;
    }
    if (analysis.reason === "overwhelming_position" && before !== null) return before > 50
      ? `Not the most precise, but still winning.${best ? ` ${best} was stronger.` : ""}`
      : `The position was lost either way.${best ? ` ${best} held out longer.` : ""}`;
  }

  // In the book the opening is the news. A book line the engine dislikes is still named, with the engine's doubt.
  if (book && book.kind !== "left") {
    if (isError(mark)) return `This is the ${book.name}, a line the engine does not like.${best ? ` ${best} was its choice.` : ""}`;
    return book.kind === "named"
      ? pick(`Book move. This is the ${book.name}.`, `Known theory. This is the ${book.name}.`, `This is the ${book.name}, a book move.`)
      : pick(`Book move. Still the ${book.name}.`, `Still theory in the ${book.name}.`, `Still in the book of the ${book.name}.`);
  }
  // A serious error says what went wrong rather than where the book ended.
  if (book && !serious(mark)) {
    const lead = `This leaves the book of the ${book.name}.`;
    if (mark === "best") return `${lead} The engine would have played it too.`;
    return best ? `${lead} ${mark === "inaccuracy" ? `${best} was more accurate.` : `The engine preferred ${best}.`}` : lead;
  }

  // The opponent's error is a chance only for the side that came out of it at least level.
  if (serious(previousMark) && serious(mark) && before !== null && after !== null && before >= 50 && after > WORSE) {
    if (move.color === userColor) return best ? `You missed a chance here. ${best} punished your opponent’s last move.` : "You missed a chance to punish your opponent’s last move.";
    return best ? `Your opponent missed a chance here. ${best} punished your last move.` : "Your opponent missed a chance to punish your last move.";
  }
  if (serious(previousMark) && (mark === "best" || mark === "excellent") && after !== null && after >= BETTER) {
    if (mark === "best") return "This punishes the last move. The engine would have played it too.";
    return best ? `This punishes the last move. Almost as good as the engine’s ${best}.` : "This punishes the last move.";
  }

  if (serious(mark) && before !== null && after !== null) {
    // Only a capture, check or promotion is worth naming: the board shows the same reply as the red arrow.
    const forcing = reply && /[x+#=]/.test(reply) ? reply : null;
    const change = swing(before, after);
    const lead = forcing && change ? `This allows ${forcing} and ${change}.` : forcing ? `This allows ${forcing}.` : change ? `This ${change}.` : null;
    if (lead) return best ? `${lead} ${best} ${before >= BETTER ? "kept the advantage" : before > WORSE ? "kept the game level" : "held on better"}.` : lead;
  }

  switch (mark) {
    case "best": return pick("The engine would have played this too.", "The engine’s first choice.", "Exactly the move the engine wanted.");
    case "excellent": return best ? pick(`Almost as good as the engine’s ${best}.`, `Very close to the engine’s ${best}.`, `The engine chose ${best}, but there is little in it.`) : "Almost as good as the engine’s choice.";
    case "good": return best ? pick(`A sound move. ${best} was a little stronger.`, `A solid choice. The engine preferred ${best}.`, `Fine, though ${best} was a little stronger.`) : "A sound move.";
    case "inaccuracy": return best ? pick(`${best} was more accurate.`, `A small slip. ${best} was more accurate.`, `Not quite right. ${best} was more accurate.`) : "There was a more accurate move.";
    case "mistake": return best ? `${best} was clearly better.` : "There was a clearly better move.";
    case "blunder": return best ? `This gives away a lot. ${best} was the move.` : "This gives away a lot.";
  }
}

/** A serious error of the player's own made in a hurry: with the clock nearly out, or played at once with time to spare. */
function clockNote({ move, mark, book, userColor, spent, baseSeconds }: VerdictInput): string | null {
  // Book moves are played from memory, quickly and on purpose.
  if (move.color !== userColor || !serious(mark) || (book && book.kind !== "left")) return null;
  if (move.clockSeconds !== undefined && move.clockSeconds < Math.min(30, (baseSeconds ?? 300) / 10)) return `You had only ${Math.floor(move.clockSeconds)} s left on the clock.`;
  // In bullet a move in three seconds is an ordinary one.
  if (spent === undefined || spent > 3 || (baseSeconds !== undefined && baseSeconds < 180)) return null;
  return spent < 1 ? "You played it at once; it deserved a longer look." : `You played it in ${spent} s; it deserved a longer look.`;
}

/**
 * The coach's line on a move when the AI coach wrote none, built from the saved engine results alone.
 * Empty when the move has no mark. The most specific thing known about the move wins: a forced mate
 * or only move, then the opening, then what an error cost or missed, then the plain mark.
 */
export function moveVerdict(input: VerdictInput): string {
  const text = verdict(input);
  const note = text && clockNote(input);
  return note ? `${text} ${note}` : text;
}
