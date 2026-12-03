#!/usr/bin/env bun
export {
  runDeepLogs,
  runGhApiText,
  stringifyGhError,
  GhCliError,
  type GhCommandResult,
  type GhCliErrorDetails,
  type GhApiRunner,
  type PostHogQueryRunner,
  type DeepLogsJobResult,
  type DeepLogsReport,
  type DeepLogsNoJobsFound,
} from "../../../../src/investigation/deep-logs";

if (import.meta.main) {
  const [repo, runId, jobFilter] = process.argv.slice(2);

  if (!repo || !runId) {
    console.error(JSON.stringify({
      error: "Usage: deep-logs.ts <owner/repo> <run_id> [job_name_filter]",
    }));
    process.exit(1);
  }

  try {
    const { runDeepLogs } = await import("../../../../src/investigation/deep-logs");
    const report = await runDeepLogs(repo, runId, jobFilter);
    console.log(JSON.stringify(report));
  } catch (error) {
    const { stringifyGhError } = await import("../../../../src/investigation/deep-logs");
    console.error(stringifyGhError(error));
    process.exit(1);
  }
}
