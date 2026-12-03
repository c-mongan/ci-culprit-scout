#!/usr/bin/env bun
export {
  checkJobHistory,
  type CheckJobHistoryInput,
  type CheckJobHistoryOutput,
  type PostHogQueryRunner,
} from "../../../../src/investigation/check-job-history";

if (import.meta.main) {
  const raw = await Bun.stdin.text();
  let input: import("../../../../src/investigation/check-job-history").CheckJobHistoryInput;

  try {
    input = JSON.parse(raw);
  } catch {
    console.error(JSON.stringify({ error: "Invalid JSON input. Expected: {repo, jobName, branch?}" }));
    process.exit(1);
  }

  if (!input.repo || !input.jobName) {
    console.error(JSON.stringify({ error: "Missing required fields: repo, jobName" }));
    process.exit(1);
  }

  try {
    const { checkJobHistory } = await import("../../../../src/investigation/check-job-history");
    const result = await checkJobHistory(input);
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
    }));
    process.exit(1);
  }
}
