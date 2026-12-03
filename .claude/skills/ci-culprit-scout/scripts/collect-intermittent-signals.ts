#!/usr/bin/env bun
export {
  collectIntermittentSignals,
  type CollectIntermittentSignalsInput,
  type CollectIntermittentSignalsOutput,
  type PostHogQueryRunner,
} from "../../../../src/investigation/collect-intermittent-signals";

if (import.meta.main) {
  const raw = await Bun.stdin.text();
  let input: import("../../../../src/investigation/collect-intermittent-signals").CollectIntermittentSignalsInput;

  try {
    input = JSON.parse(raw);
  } catch {
    console.error(JSON.stringify({ error: "Invalid JSON input. Expected: {repo, runId, jobName, currentErrors}" }));
    process.exit(1);
  }

  if (!input.repo || !input.runId || !input.jobName || !Array.isArray(input.currentErrors)) {
    console.error(JSON.stringify({ error: "Missing required fields: repo, runId, jobName, currentErrors" }));
    process.exit(1);
  }

  try {
    const { collectIntermittentSignals } = await import("../../../../src/investigation/collect-intermittent-signals");
    const result = await collectIntermittentSignals(input);
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
    }));
    process.exit(1);
  }
}
