/**
 * Retry checker — checks if a GitHub Actions run has retry data.
 * If the run is attempt > 1, fetches previous attempts and analyzes the signal.
 * Does NOT classify or make decisions — that's the LLM's job.
 */

import { analyzeRetrySignal } from "../extractors/retry-signals";

export interface CheckRetryInput {
  repo: string;
  runId: number;
}

export interface GitHubRun {
  id: number;
  run_attempt: number;
  conclusion: string | null;
  head_sha: string;
  status: string;
}

export interface CheckRetryOutput {
  currentRunId: number;
  currentAttempt: number;
  currentConclusion: string;
  previousAttempts: {
    attempt: number;
    conclusion: string;
    runId: number;
  }[];
  isRetry: boolean;
  previousAttemptFailed: boolean;
  retriedAndPassed: boolean;
  retriedAndFailed: boolean;
  signal:
    | "PROVEN_INTERMITTENT"
    | "PERSISTENT_FAILURE"
    | "FIRST_ATTEMPT"
    | "INSUFFICIENT_DATA";
  headSha: string;
  evidence: string;
}

export type GhApiJsonRunner = <T>(endpoint: string) => Promise<T>;

async function ghApi<T>(endpoint: string): Promise<T> {
  const proc = Bun.spawn(["gh", "api", endpoint], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const text = await new Response(proc.stdout).text();
  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    const stderr = await new Response(proc.stderr).text();
    throw new Error(`gh api failed: ${stderr.trim()}`);
  }
  return JSON.parse(text) as T;
}

export async function checkRetry(
  input: CheckRetryInput,
  runGhApi: GhApiJsonRunner = ghApi
): Promise<CheckRetryOutput> {
  const { repo, runId } = input;

  // Fetch current run
  const run = await runGhApi<GitHubRun>(`repos/${repo}/actions/runs/${runId}`);
  const currentAttempt = run.run_attempt;
  const currentConclusion = run.conclusion ?? run.status;
  const headSha = run.head_sha;

  // If first attempt, no need to fetch previous
  if (currentAttempt === 1) {
    const signal = analyzeRetrySignal(runId, 1, currentConclusion, []);
    return {
      ...signal,
      headSha,
      evidence: `Run ${runId} is on its first attempt. No retry data available.`,
    };
  }

  // Fetch previous attempts
  const previousAttempts: { attempt: number; conclusion: string; runId: number }[] = [];
  for (let attempt = 1; attempt < currentAttempt; attempt++) {
    try {
      const prev = await runGhApi<GitHubRun>(
        `repos/${repo}/actions/runs/${runId}/attempts/${attempt}`
      );
      previousAttempts.push({
        attempt,
        conclusion: prev.conclusion ?? prev.status,
        runId: prev.id,
      });
    } catch {
      // Some attempts may not be fetchable; continue
    }
  }

  const signal = analyzeRetrySignal(
    runId,
    currentAttempt,
    currentConclusion,
    previousAttempts
  );

  // Build human-readable evidence
  let evidence: string;
  switch (signal.signal) {
    case "PROVEN_INTERMITTENT":
      evidence =
        `Run ${runId} attempt ${currentAttempt} passed after ` +
        `attempt ${currentAttempt - 1} failed on the same SHA ${headSha.slice(0, 7)}. ` +
        `This proves the failure was intermittent.`;
      break;
    case "PERSISTENT_FAILURE":
      evidence =
        `Run ${runId} failed on attempt ${currentAttempt} as well as ` +
        `previous attempt(s). The failure is persistent on SHA ${headSha.slice(0, 7)}.`;
      break;
    case "INSUFFICIENT_DATA":
      evidence =
        `Run ${runId} is attempt ${currentAttempt} but previous attempt data ` +
        `could not be fully retrieved.`;
      break;
    default:
      evidence = `Run ${runId} is on its first attempt.`;
  }

  return { ...signal, headSha, evidence };
}
