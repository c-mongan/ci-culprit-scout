import { describe, expect, it } from "bun:test";
import {
  loadBenchmarkInputs,
  renderBenchmarkMarkdown,
  scoreBenchmarkManifest,
} from "../../evals/score-proven-benchmark";

describe("score-proven-benchmark", () => {
  it("scores the checked-in benchmark manifest with the expected headline metrics", () => {
    const { manifest, groundTruth } = loadBenchmarkInputs();
    const summary = scoreBenchmarkManifest(manifest, groundTruth);

    expect(summary.corpusSize).toBe(107);
    expect(summary.benchmarkSize).toBe(89);
    expect(summary.description).toContain("89-case proven subset");
    expect(summary.availability).toEqual({
      failed_run_id: 35,
      fix_run_only: 2,
      historical_doc_only: 52,
    });

    const scriptsOnly = summary.methods.find((method) => method.key === "rules_only");
    const workflowHistory = summary.methods.find(
      (method) => method.key === "history_aware_policy"
    );
    const runAttempt = summary.methods.find((method) => method.key === "retry_only_policy");

    expect(scriptsOnly).toMatchObject({ correct: 30, total: 89, accuracyPct: 33.7 });
    expect(workflowHistory).toMatchObject({ correct: 78, total: 89, accuracyPct: 87.6 });
    expect(runAttempt).toMatchObject({ correct: 53, total: 89, accuracyPct: 59.6 });
    expect(scriptsOnly?.byClass.INFRA).toEqual({ total: 1, correct: 0 });
    expect(workflowHistory?.byClass.INFRA).toEqual({ total: 1, correct: 0 });
    expect(runAttempt?.byClass.INFRA).toEqual({ total: 1, correct: 0 });
  });

  it("renders a markdown scorecard with the canonical headline", () => {
    const { manifest, groundTruth } = loadBenchmarkInputs();
    const markdown = renderBenchmarkMarkdown(scoreBenchmarkManifest(manifest, groundTruth));

    expect(markdown).toContain("# Proven Benchmark Scorecard");
    expect(markdown).toContain("Canonical headline: **87.6% (78/89)**");
    expect(markdown).toContain(
      "| History-Aware Policy (canonical) | 78/89 | 87.6% | 41/41 | 36/36 | 1/11 | 0/1 |"
    );
    expect(markdown).toContain("| Rules Only | 30/89 | 33.7% | 30/41 | 0/36 | 0/11 | 0/1 |");
    expect(markdown).toContain("| Retry-Only Policy | 53/89 | 59.6% | 41/41 | 12/36 | 0/11 | 0/1 |");
  });
});
