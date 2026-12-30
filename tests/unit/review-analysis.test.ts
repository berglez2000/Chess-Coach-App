import { expect, it } from "vitest";
import { toReviewAnalysis } from "@/lib/analysis/review";
it("treats missing and unsupported saved assessment versions as unavailable", () => {
  expect(toReviewAnalysis(null)).toBeNull();
  expect(toReviewAnalysis({ assessment: { policyVersion: 2 }, bestMoveSan: null, pvSan: [], runId: "run", analyzedAt: new Date() })).toBeNull();
});
it("reads the node limit of a saved search and leaves it out when the search had none", () => {
  const evaluation = { perspective: "WHITE", score: { kind: "cp", value: 20, bound: "exact" }, depth: 21, pv: ["e2e4"] };
  const row = { assessment: { policyVersion: 1, quality: "normal", reason: "cp_loss", cpLoss: 0, facts: { before: evaluation, after: evaluation } }, bestMoveSan: "e4", pvSan: ["e4"], runId: "run", analyzedAt: new Date() };
  expect(toReviewAnalysis({ ...row, configuration: { depth: 18, nodes: 1_000_000 } })).toHaveProperty("nodes", 1_000_000);
  for (const configuration of [{ depth: 12, moveTimeMs: null }, { depth: 18, nodes: null }, undefined]) expect(toReviewAnalysis({ ...row, configuration })).not.toHaveProperty("nodes");
});
