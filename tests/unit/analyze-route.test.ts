vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: "test-user" }), requireApiUser: async () => ({ id: "test-user" }) }));
import { expect, it, vi } from "vitest";
const { analyze, coach, findUnique } = vi.hoisted(() => ({ analyze: vi.fn(), coach: vi.fn(), findUnique: vi.fn().mockResolvedValue({ analysisStatus: "PENDING" }) }));
vi.mock("@/lib/analysis/client", () => ({ analyzeSavedGame: analyze }));
vi.mock("@/lib/coaching/client", () => ({ coachSavedGame: coach }));
vi.mock("@/lib/db/client", () => ({ getDb: () => ({ game: { findUnique } }) }));
import { POST } from "@/app/api/games/[id]/analyze/route";
const request = () => POST(new Request("http://localhost/api/games/game/analyze", { method: "POST" }), { params: Promise.resolve({ id: "game" }) });
const engineCompleted = { status: "ENGINE_COMPLETED", analyzedMoves: 2 };
it.each([
  [{ status: "NOT_FOUND" }, 404, "GAME_NOT_FOUND"],
  [{ status: "NOT_READY" }, 409, "ANALYSIS_NOT_READY"],
  [{ status: "FAILED", code: "ANALYSIS_FAILED", message: "Safe failure" }, 500, "ANALYSIS_FAILED"],
])("maps engine failure to stable HTTP response (%#)", async (result, status, code) => {
  analyze.mockResolvedValueOnce(result);
  const response = await request();
  expect(response.status).toBe(status);
  if (code) expect(await response.json()).toHaveProperty("error.code", code);
});
it("returns combined engine+coaching result on success", async () => {
  analyze.mockResolvedValueOnce(engineCompleted);
  coach.mockResolvedValueOnce({ status: "COMPLETED", annotatedMoments: 3 });
  const response = await request();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).toHaveProperty("engine.status", "ENGINE_COMPLETED");
  expect(body).toHaveProperty("coaching.status", "COMPLETED");
});
it("returns 200 with coaching failure included when coaching fails non-fatally", async () => {
  analyze.mockResolvedValueOnce(engineCompleted);
  coach.mockResolvedValueOnce({ status: "AI_FAILED", code: "MISSING_KEY", message: "No key." });
  const response = await request();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).toHaveProperty("engine.status", "ENGINE_COMPLETED");
  expect(body).toHaveProperty("coaching.status", "AI_FAILED");
});
it("sanitizes unexpected setup errors", async () => {
  analyze.mockRejectedValueOnce(new Error("private database URL"));
  const response = await request();
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("private");
});

it.each(["ENGINE_COMPLETED", "AI_RUNNING"])("routes %s retries directly to coaching", async analysisStatus => {
  analyze.mockClear();
  findUnique.mockResolvedValueOnce({ analysisStatus });
  coach.mockResolvedValueOnce({ status: "COMPLETED", annotatedMoments: 0 });
  expect((await request()).status).toBe(200);
  expect(analyze).not.toHaveBeenCalled();
});
it("rejects a stale coaching retry when the server lease is active", async () => {
  findUnique.mockResolvedValueOnce({ analysisStatus: "AI_RUNNING" });
  coach.mockResolvedValueOnce({ status: "NOT_READY" });
  expect((await request()).status).toBe(409);
});
it("sanitizes a database outage before starting either stage", async () => {
  findUnique.mockRejectedValueOnce(new Error("private credentials"));
  const response = await request();
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("private");
});
it("ends a review on the engine results, without an error, when AI coaching is off", async () => {
  analyze.mockResolvedValueOnce(engineCompleted);
  coach.mockResolvedValueOnce({ status: "DISABLED" });
  const response = await request();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ engine: engineCompleted, coaching: { status: "DISABLED" } });
});
const again = (body: string) => POST(new Request("http://localhost/api/games/game/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body }), { params: Promise.resolve({ id: "game" }) });
it.each(["COMPLETED", "ENGINE_COMPLETED"])("runs the engine again on a %s review when asked to", async analysisStatus => {
  analyze.mockClear();
  findUnique.mockResolvedValueOnce({ analysisStatus });
  analyze.mockResolvedValueOnce(engineCompleted);
  coach.mockResolvedValueOnce({ status: "COMPLETED", annotatedMoments: 1 });
  const response = await again('{"again":true}');
  expect(response.status).toBe(200);
  expect(analyze).toHaveBeenCalledExactlyOnceWith("game", "test-user", true);
  expect(await response.json()).toHaveProperty("coaching.status", "COMPLETED");
});
it.each([undefined, "{}", '{"again":false}'])("does not run a review again without being asked to (body %s)", async body => {
  analyze.mockClear();
  analyze.mockResolvedValueOnce(engineCompleted);
  coach.mockResolvedValueOnce({ status: "COMPLETED", annotatedMoments: 0 });
  expect((await (body === undefined ? request() : again(body))).status).toBe(200);
  expect(analyze).toHaveBeenCalledExactlyOnceWith("game", "test-user", false);
});
it.each(['{"again":"yes"}', '{"again":true,"depth":30}', "again", "[]"])("rejects the body %s before touching the game", async body => {
  analyze.mockClear(); findUnique.mockClear();
  const response = await again(body);
  expect(response.status).toBe(400);
  expect(await response.json()).toHaveProperty("error.code", "INVALID_REQUEST");
  expect(findUnique).not.toHaveBeenCalled();
  expect(analyze).not.toHaveBeenCalled();
});
