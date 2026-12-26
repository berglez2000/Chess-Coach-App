vi.mock("@/lib/auth/session", () => ({ requireUser: async () => ({ id: "test-user" }), requireApiUser: async () => ({ id: "test-user" }) }));
import { afterEach, expect, it, vi } from "vitest";
import { EMPTY_PLAN_STATE } from "@/lib/weekly-plan/contract";
const mocks = vi.hoisted(() => ({ selection: vi.fn(), prior: vi.fn(), generate: vi.fn(), createClient: vi.fn(() => ({})), state: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ getDb: () => ({ weeklyPlanGeneration: { findUnique: mocks.prior } }) }));
vi.mock("@/lib/coaching/settings", () => ({ getCoachingSelection: mocks.selection }));
vi.mock("@/lib/coaching/api-keys", () => ({ getPersonalApiKey: async () => "personal-key" }));
vi.mock("@/lib/weekly-plan/ai-client", () => ({ createPlanClient: mocks.createClient, planProviderAvailable: () => true }));
vi.mock("@/lib/weekly-plan/generate", () => ({ generatePlan: mocks.generate }));
vi.mock("@/lib/weekly-plan/repository", () => ({ getPlanState: mocks.state, mutateDraft: vi.fn() }));
vi.mock("@/lib/weekly-plan/catalog", () => ({ currentResourceKeys: async () => new Set<string>() }));
import { POST } from "@/app/api/learning/plan/route";
const requestId = "3f0c2f6e-8f4b-4c57-9a56-2b1f6f0f1a11";
const generate = () => POST(new Request("http://localhost/api/learning/plan", { method: "POST", body: JSON.stringify({ action: "GENERATE", expectedRevision: 0, requestId }) }));
afterEach(() => vi.clearAllMocks());
it("refuses a new proposal, before any provider is set up, while AI coaching is off", async () => {
  mocks.selection.mockResolvedValue({ enabled: false, provider: "OPENAI", model: "gpt-5.4-mini" }); mocks.prior.mockResolvedValue(null);
  const response = await generate();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: { message: "AI coaching is turned off in Settings. Turn it on to generate a new proposal." } });
  expect(mocks.createClient).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
});
it("generates with the saved selection while AI coaching is on", async () => {
  mocks.selection.mockResolvedValue({ enabled: true, provider: "OPENAI", model: "gpt-5.4-mini" }); mocks.prior.mockResolvedValue(null); mocks.state.mockResolvedValue(EMPTY_PLAN_STATE);
  expect((await generate()).status).toBe(200);
  expect(mocks.createClient).toHaveBeenCalledExactlyOnceWith("OPENAI", "gpt-5.4-mini", "personal-key");
  expect(mocks.generate).toHaveBeenCalledOnce();
});
