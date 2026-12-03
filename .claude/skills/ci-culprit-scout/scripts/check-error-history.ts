#!/usr/bin/env bun
export {
  checkErrorHistory,
  type CheckErrorHistoryInput,
  type CheckErrorHistoryOutput,
  type PostHogQueryRunner,
} from "../../../../src/investigation/check-error-history";

if (import.meta.main) {
  const raw = await Bun.stdin.text();
  let input: import("../../../../src/investigation/check-error-history").CheckErrorHistoryInput;

  try {
    input = JSON.parse(raw);
  } catch {
    console.error(JSON.stringify({ error: "Invalid JSON input. Expected: {repo, jobName, currentErrors, currentRunId}" }));
    process.exit(1);
  }

  if (!input.repo || !input.jobName || !input.currentErrors || !input.currentRunId) {
    console.error(JSON.stringify({ error: "Missing required fields: repo, jobName, currentErrors, currentRunId" }));
    process.exit(1);
  }

  try {
    const { checkErrorHistory } = await import("../../../../src/investigation/check-error-history");
    const result = await checkErrorHistory(input);
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
    }));
    process.exit(1);
  }
}
