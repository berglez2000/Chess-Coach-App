import { afterEach, expect, it, vi } from "vitest";
import { importGame } from "@/lib/games/import-game";
import * as parser from "@/lib/pgn/parse";

const create = vi.fn().mockResolvedValue({ id: "saved-game" });
const findDuplicate = vi.fn().mockResolvedValue(null);
const repository = { create, findDuplicate };
afterEach(() => { vi.restoreAllMocks(); create.mockClear(); findDuplicate.mockClear(); });

it.each(["WHITE", "BLACK"])("saves server-derived moves for %s", async (userColor) => {
  const result = await importGame({ userColor, pgn: "1. e4 e5 *", moves: ["forged"] }, repository);
  expect(result).toMatchObject({ gameId: "saved-game", status: "PENDING", userColor });
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ moves: [
    expect.objectContaining({ ply: 1, uci: "e2e4" }), expect.objectContaining({ ply: 2, uci: "e7e5" }),
  ] }), userColor);
});
it.each([undefined, "", "RED", "white"])("rejects invalid color (%#) before storage", async (userColor) => {
  expect(await importGame({ userColor, pgn: "1. e4 *" }, repository)).toMatchObject({ error: { code: "INVALID_INPUT", fields: { userColor: expect.any(String) } } });
  expect(create).not.toHaveBeenCalled();
});
it.each([undefined, "", "   ", "1. e4 e5 2. Bh6 *", "x".repeat(100_001)])("rejects invalid PGN (%#) before storage", async (pgn) => {
  expect(await importGame({ userColor: "WHITE", pgn }, repository)).toMatchObject({ error: { fields: { pgn: expect.any(String) } } });
  expect(create).not.toHaveBeenCalled();
});
it.each([null, [], 3])("rejects non-object input (%#)", async (input) => {
  expect(await importGame(input, repository)).toMatchObject({ error: { code: "INVALID_INPUT" } });
  expect(create).not.toHaveBeenCalled();
});
it("sanitizes unexpected parser and database failures", async () => {
  create.mockRejectedValueOnce(new Error("private database URL"));
  const input = { userColor: "WHITE", pgn: "1. e4 *" };
  const failed = await importGame(input, repository);
  expect(failed).toMatchObject({ error: { code: "IMPORT_FAILED", message: expect.stringContaining("try again") } });
  expect(JSON.stringify(failed)).not.toContain("private");
  vi.spyOn(parser, "parsePgn").mockImplementation(() => { throw new Error("private parser details"); });
  expect(await importGame(input, repository)).toEqual(failed);
});
it("links to the saved game instead of storing the same moves again", async () => {
  findDuplicate.mockResolvedValueOnce({ id: "first-game" });
  expect(await importGame({ userColor: "WHITE", pgn: "1. e4 e5 *" }, repository)).toEqual({ error: { code: "DUPLICATE_GAME", message: expect.any(String), gameId: "first-game" } });
  expect(findDuplicate).toHaveBeenCalledWith(expect.objectContaining({ moves: [expect.objectContaining({ uci: "e2e4" }), expect.objectContaining({ uci: "e7e5" })] }));
  expect(create).not.toHaveBeenCalled();
});
it("saves recordings without checking the library for the same moves", async () => {
  await importGame({ userColor: "WHITE", pgn: "1. e4 e5 *", recordingId: "12345678-1234-4234-8234-123456789abc" }, repository);
  expect(findDuplicate).not.toHaveBeenCalled();
  expect(create).toHaveBeenCalledOnce();
});
