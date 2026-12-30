import { createTestOwner } from "../support/test-owner";
import { randomUUID } from "node:crypto";
import { Chess } from "chess.js";
import { afterAll, beforeAll, expect, it } from "vitest";
import { analyzeGame } from "@/lib/analysis/orchestrate";
import { createAnalysisRepository } from "@/lib/analysis/repository";
import { listGames, findGame, openingOverview } from "@/lib/games/queries";
import { saveNote } from "@/lib/games/notes";
import { parsePgn } from "@/lib/pgn/parse";
import type { EngineResult } from "@/types/engine";
import { assertTestDatabase, createTestDb } from "../support/database";
const db = createTestDb();
let ownerId: string;
const ids: string[] = [randomUUID(), randomUUID()];
const game = parsePgn('[White "Library player"]\n[Date "2026.01.02"]\n\n1. e4 e5 *');
beforeAll(async () => {
  await assertTestDatabase(db);
  ownerId = await createTestOwner(db);
  for (const [index, id] of ids.entries()) await db.game.create({ data: {
    id, ownerId, pgn: game.pgn, initialFen: game.initialFen, ...game.metadata,
    playedAt: new Date(game.metadata.playedAt!), userColor: index ? "BLACK" : "WHITE",
    createdAt: new Date(`2026-01-0${index + 1}T00:00:00Z`),
    moves: { create: [...game.moves].reverse() },
  } });
});
afterAll(async () => {
  await assertTestDatabase(db);
  await db.game.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { id: ownerId } });
  await db.$disconnect();
});
it("lists newest first with serializable summaries only", async () => {
  const saved = (await listGames(db, ownerId)).filter(item => ids.includes(item.id));
  expect(saved.map(item => item.id)).toEqual([...ids].reverse());
  expect(saved[0]).toMatchObject({ status: "PENDING", userColor: "BLACK", playedAt: "2026-01-02T00:00:00.000Z" });
  expect(saved[0]).not.toHaveProperty("pgn");
  expect(saved[0]).not.toHaveProperty("moves");
});
it.each([0, 1])("restores saved orientation and ordered replay (%#)", async (index) => {
  const saved = await findGame(db, ids[index], ownerId);
  expect(saved?.userColor).toBe(index ? "BLACK" : "WHITE");
  expect(saved?.game).toEqual({ initialFen: game.initialFen, metadata: game.metadata, coaching: null, details: {}, moves: game.moves.map(move => ({ ...move, analysis: null, coaching: null, openingName: "King's Pawn Game" })) });
  expect(JSON.parse(JSON.stringify(saved))).toEqual(saved);
});
it("returns the node limit a review was saved with, and none for a review limited by depth", async () => {
  const short = parsePgn("1. e4 e5 *");
  const engine = { analyze: async (fen: string): Promise<EngineResult> => {
    const move = new Chess(fen).moves({ verbose: true })[0];
    return { perspective: fen.split(" ")[1] === "w" ? "WHITE" : "BLACK", bestMove: move.from + move.to, evaluation: { depth: 21, score: { kind: "cp", value: 10, bound: "exact" }, pv: [move.from + move.to] } };
  } };
  const configuration = { engine: "Stockfish", adapterVersion: 1, depth: 18, moveTimeMs: null, timeoutMs: 30000, threads: 1, hashMb: 16, multiPv: 1 } as const;
  for (const nodes of [1_000_000, null]) {
    const { id } = await db.game.create({ data: { ownerId, pgn: short.pgn, initialFen: short.initialFen, ...short.metadata, userColor: "WHITE", moves: { create: short.moves } }, select: { id: true } });
    try {
      expect(await analyzeGame(id, createAnalysisRepository(db, ownerId), () => ({ engine, configuration: { ...configuration, nodes } }))).toHaveProperty("status", "ENGINE_COMPLETED");
      const analyses = (await findGame(db, id, ownerId))!.game.moves.map(move => move.analysis);
      expect(analyses.map(analysis => analysis?.before?.depth)).toEqual([21, 21]);
      expect(analyses.map(analysis => analysis?.nodes)).toEqual(nodes ? [nodes, nodes] : [undefined, undefined]);
    } finally { await db.game.delete({ where: { id } }); }
  }
});
it("names the position after each move the opening book knows", async () => {
  const najdorf = parsePgn("1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. h4 *");
  const { id } = await db.game.create({ data: { ownerId, pgn: najdorf.pgn, initialFen: najdorf.initialFen, ...najdorf.metadata, userColor: "WHITE", moves: { create: najdorf.moves } }, select: { id: true } });
  try {
    const saved = await findGame(db, id, ownerId);
    expect(saved).toMatchObject({ openingName: "Sicilian Defense: Najdorf Variation", eco: "B90", openingFamily: "Sicilian Defense" });
    expect(saved?.game.metadata).toMatchObject({ openingName: "Sicilian Defense: Najdorf Variation", eco: "B90", openingFamily: "Sicilian Defense" });
    expect(saved?.game.moves.map(move => move.openingName)).toEqual(["King's Pawn Game", "Sicilian Defense", "Sicilian Defense", "Sicilian Defense: Modern Variations",
      "Sicilian Defense", "Sicilian Defense", undefined, "Sicilian Defense: Modern Variations, Main Line", undefined, "Sicilian Defense: Najdorf Variation", undefined]);
  } finally { await db.game.delete({ where: { id } }); }
});
it("lists the games of one opening family and counts the results in each", async () => {
  const owner = await createTestOwner(db), stranger = await createTestOwner(db);
  const games: [string, "WHITE" | "BLACK", string][] = [
    ["1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6", "WHITE", "1-0"], ["1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6", "WHITE", "1/2-1/2"],
    ["1. e4 c5 2. c3", "BLACK", "1-0"], ["1. e4 c5", "BLACK", "*"],
    ["1. e4 e5 2. Nf3 Nc6 3. Bc4", "WHITE", "0-1"],
    ['[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4', "WHITE", "1-0"],
  ];
  try {
    for (const [index, [moves, userColor, result]] of games.entries()) {
      const parsed = parsePgn(`${moves} ${result}`);
      await db.game.create({ data: { ownerId: owner, pgn: parsed.pgn, initialFen: parsed.initialFen, ...parsed.metadata, userColor, createdAt: new Date(Date.UTC(2026, 0, index + 1)), moves: { create: parsed.moves } } });
    }
    const sicilian = parsePgn("1. e4 c5 1-0");
    await db.game.create({ data: { ownerId: stranger, pgn: sicilian.pgn, initialFen: sicilian.initialFen, ...sicilian.metadata, userColor: "WHITE", moves: { create: sicilian.moves } } });

    expect((await listGames(db, owner)).map(item => item.openingFamily)).toEqual([null, "Italian Game", "Sicilian Defense", "Sicilian Defense", "Sicilian Defense", "Sicilian Defense"]);
    const family = await listGames(db, owner, { family: "Sicilian Defense" });
    expect(family.map(item => [item.openingName, item.eco, item.openingFamily])).toEqual([
      ["Sicilian Defense", "B20", "Sicilian Defense"], ["Sicilian Defense: Alapin Variation", "B22", "Sicilian Defense"],
      ["Sicilian Defense: Dragon Variation", "B70", "Sicilian Defense"], ["Sicilian Defense: Najdorf Variation", "B90", "Sicilian Defense"],
    ]);
    expect(await listGames(db, owner, { family: "Sicilian Defense", limit: 1 })).toHaveLength(1);
    expect((await listGames(db, owner, { family: null })).map(item => item.openingName)).toEqual([null]);
    expect(await listGames(db, owner, { family: "Sicilian Defense: Najdorf Variation" })).toEqual([]);
    // Another owner's games are neither listed nor counted.
    expect(await listGames(db, stranger, { family: "Italian Game" })).toEqual([]);

    expect(await openingOverview(db, owner)).toEqual([
      { family: "Sicilian Defense", games: 4, white: { wins: 1, draws: 1, losses: 0 }, black: { wins: 0, draws: 0, losses: 1 }, score: 50 },
      { family: "Italian Game", games: 1, white: { wins: 0, draws: 0, losses: 1 }, black: { wins: 0, draws: 0, losses: 0 }, score: 0 },
      { family: null, games: 1, white: { wins: 1, draws: 0, losses: 0 }, black: { wins: 0, draws: 0, losses: 0 }, score: 100 },
    ]);
    expect(await openingOverview(db, stranger)).toEqual([{ family: "Sicilian Defense", games: 1, white: { wins: 1, draws: 0, losses: 0 }, black: { wins: 0, draws: 0, losses: 0 }, score: 100 }]);
  } finally {
    await db.game.deleteMany({ where: { ownerId: { in: [owner, stranger] } } });
    await db.user.deleteMany({ where: { id: { in: [owner, stranger] } } });
  }
});
it("tells a review what the owner's other games played from its positions", async () => {
  const owner = await createTestOwner(db), stranger = await createTestOwner(db);
  const italian = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5";
  const save = async (user: string, moves: string, userColor: "WHITE" | "BLACK", date: string) => {
    const parsed = parsePgn(`[Date "${date}"]\n\n${moves}`);
    return (await db.game.create({ data: { ownerId: user, pgn: parsed.pgn, initialFen: parsed.initialFen, ...parsed.metadata, playedAt: new Date(parsed.metadata.playedAt!), userColor, moves: { create: parsed.moves } }, select: { id: true } })).id;
  };
  try {
    const first = await save(owner, `${italian} 4. c3 Nf6 5. d3 d6 6. O-O h6 1-0`, "WHITE", "2026.12.01");
    const second = await save(owner, `${italian} 4. c3 Nf6 5. d4 0-1`, "WHITE", "2026.12.10");
    // Neither the owner's games from the other side of the board nor anyone else's games count.
    await save(owner, `${italian} 4. b4 1-0`, "BLACK", "2026.12.11");
    await save(stranger, `${italian} 4. Nc3 1-0`, "WHITE", "2026.12.12");
    const reviewed = await save(owner, `${italian} 4. d3 Nf6 5. O-O d6 6. c3 a6 *`, "WHITE", "2026.12.24");

    const saved = await findGame(db, reviewed, owner);
    expect(saved?.game.moves.flatMap(move => move.history ? [[move.ply, move.history]] : [])).toEqual([
      [7, { games: 2, moves: [{ san: "c3", games: 2, record: { wins: 1, draws: 0, losses: 1 }, gameId: second, ply: 7 }] }],
      // The first game reached the same position by another move order.
      [12, { games: 1, moves: [{ san: "h6", games: 1, record: { wins: 1, draws: 0, losses: 0 }, gameId: first, ply: 12 }] }],
    ]);
    // The older game is told about the later ones too.
    expect((await findGame(db, second, owner))?.game.moves.flatMap(move => move.history ? [[move.ply, move.history.moves.map(choice => choice.san)]] : [])).toEqual([[9, ["d3"]]]);
    expect((await findGame(db, (await db.game.findFirstOrThrow({ where: { ownerId: stranger }, select: { id: true } })).id, stranger))?.game.moves.some(move => move.history)).toBe(false);
  } finally {
    await db.game.deleteMany({ where: { ownerId: { in: [owner, stranger] } } });
    await db.user.deleteMany({ where: { id: { in: [owner, stranger] } } });
  }
});
it("returns null for missing IDs", async () => {
  expect(await findGame(db, randomUUID(), ownerId)).toBeNull();
});
it("saves, trims and clears the owner's notes on a game and its moves", async () => {
  const [id, other] = ids;
  expect(await saveNote(db, id, ownerId, null, "  Rushed the opening \n")).toBe("Rushed the opening");
  expect(await saveNote(db, id, ownerId, 2, "Mirror reply")).toBe("Mirror reply");
  const saved = await findGame(db, id, ownerId);
  expect(saved?.game.note).toBe("Rushed the opening");
  expect(saved?.game.moves.map(move => move.note)).toEqual([undefined, "Mirror reply"]);
  expect((await findGame(db, other, ownerId))?.game).not.toHaveProperty("note");

  // A missing move, a missing game, and another user's game are not written.
  const stranger = await createTestOwner(db);
  try {
    expect(await saveNote(db, id, ownerId, 3, "No such move")).toBeUndefined();
    expect(await saveNote(db, randomUUID(), ownerId, null, "No such game")).toBeUndefined();
    expect(await saveNote(db, id, stranger, null, "Not mine")).toBeUndefined();
    expect(await saveNote(db, id, stranger, 2, "Not mine")).toBeUndefined();
  } finally { await db.user.deleteMany({ where: { id: stranger } }); }

  expect(await saveNote(db, id, ownerId, null, "   ")).toBeNull();
  expect(await saveNote(db, id, ownerId, 2, "")).toBeNull();
  const cleared = await findGame(db, id, ownerId);
  expect(cleared?.game).not.toHaveProperty("note");
  expect(cleared?.game.moves.some(move => "note" in move)).toBe(false);
});
