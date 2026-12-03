#!/usr/bin/env bun
export {
  checkRetry,
  type CheckRetryInput,
  type CheckRetryOutput,
  type GitHubRun,
  type GhApiJsonRunner,
} from "../../../../src/investigation/check-retry";

if (import.meta.main) {
  const { checkRetry } = await import("../../../../src/investigation/check-retry");
  try {
    const input = JSON.parse(await Bun.stdin.text());
    const result = await checkRetry(input);
    console.log(JSON.stringify(result));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown check-retry error";
    console.error(JSON.stringify({ error: message }));
    process.exit(1);
  }
}
