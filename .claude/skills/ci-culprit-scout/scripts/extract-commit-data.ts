#!/usr/bin/env bun
/**
 * Commit data extractor — collects factual signals about each commit vs the error.
 * Does NOT score or rank — that's the LLM's job.
 * Reads JSON from stdin: { commits: CommitInput[], error: ErrorInput }
 */

import { extractCommitSignals } from "../../../../src/extractors/commit-signals";
import { normalizeCommitExtractorInput } from "../../../../src/utils/commit-extractor-input";

try {
  const input = normalizeCommitExtractorInput(JSON.parse(await Bun.stdin.text()));
  const signals = extractCommitSignals(input.commits, input.error);

  // Count key signals for the LLM's reference
  const withOverlaps = signals.filter((s) => s.signals.fileOverlaps.length > 0);
  const depOnly = signals.filter((s) => s.signals.isDependencyOnly);

  console.log(JSON.stringify({
    commitCount: signals.length,
    commitsWithFileOverlaps: withOverlaps.length,
    dependencyOnlyCommits: depOnly.length,
    commits: signals,
    // Guidance for LLM
    note: withOverlaps.length === 0
      ? "No commits have file path overlaps with the error trace. Consider semantic analysis — the error may be caused by a dependency change, config change, or indirect effect."
      : `${withOverlaps.length} commit(s) touch files mentioned in the error trace.`,
  }));
} catch (error) {
  const message = error instanceof Error ? error.message : "Unknown extract-commit-data error";
  console.error(JSON.stringify({
    error: message,
    hint: "Provide per-commit file data via commit.files or commitFilesBySha[sha]. Raw GitHub compare top-level files are aggregate across the whole range.",
  }));
  process.exit(1);
}
