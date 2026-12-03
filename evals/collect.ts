#!/usr/bin/env bun
// Eval Collection Pipeline — Download real CI failures from open-source repos
// Usage: bun run evals/collect.ts --repo pytorch/pytorch --count 5
//        bun run evals/collect.ts --batch evals/repos.json

import { parseArgs } from "util";
import { mkdir, exists } from "fs/promises";
import { join } from "path";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RunMeta {
  id: number;
  head_sha: string;
  head_branch: string;
  event: string;
  created_at: string;
  conclusion: string;
  name: string;
  html_url: string;
}

interface StepMeta {
  name: string;
  conclusion: string | null;
  number: number;
  status: string;
}

interface JobMeta {
  id: number;
  name: string;
  conclusion: string | null;
  status: string;
  steps: StepMeta[];
  started_at: string | null;
  completed_at: string | null;
  html_url: string;
}

interface BatchEntry {
  name: string;
  count: number;
  since?: string;
}

interface BatchConfig {
  repos: BatchEntry[];
}

// ---------------------------------------------------------------------------
// CLI Parsing
// ---------------------------------------------------------------------------

function printHelp(): void {
  console.log(`
CI Culprit Scout — Eval Collection Pipeline

Downloads real CI failures from open-source repos via GitHub API.
Saves structured metadata + raw logs as test fixtures.

USAGE
  bun run evals/collect.ts --repo <owner/repo> --count <n> [--output <dir>] [--since <date>]
  bun run evals/collect.ts --batch <config.json> [--output <dir>]

OPTIONS
  --repo <owner/repo>   Single repo to collect from (e.g. pytorch/pytorch)
  --count <n>           Number of failed runs to collect (default: 5)
  --output <dir>        Output directory (default: evals/fixtures)
  --since <date>        Only collect runs after this date (ISO format, e.g. 2025-09-01)
  --batch <file>        Batch config JSON file (collects from multiple repos)
  --all-jobs            Save all jobs, not just failed ones (default: only failed)
  --help                Show this help message

EXAMPLES
  bun run evals/collect.ts --repo pytorch/pytorch --count 5
  bun run evals/collect.ts --batch evals/repos.json
  bun run evals/collect.ts --repo vercel/next.js --count 3 --since 2025-09-01
  bun run evals/collect.ts --repo pytorch/pytorch --count 5 --all-jobs
`);
}

function parseCli() {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      repo: { type: "string" },
      count: { type: "string" },
      output: { type: "string", default: "evals/fixtures" },
      since: { type: "string" },
      batch: { type: "string" },
      "all-jobs": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
    strict: true,
  });

  if (values.help) {
    printHelp();
    process.exit(0);
  }

  return values;
}

// ---------------------------------------------------------------------------
// GitHub API via `gh`
// ---------------------------------------------------------------------------

const RATE_LIMIT_DELAY_MS = 100;

async function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ghApi(endpoint: string): Promise<{ ok: boolean; data: string }> {
  const proc = Bun.spawn(["gh", "api", endpoint], {
    stdout: "pipe",
    stderr: "pipe",
  });

  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  const exitCode = await proc.exited;

  if (exitCode !== 0) {
    // Check for rate limit
    if (stderr.includes("rate limit") || stderr.includes("403")) {
      console.warn(`  [rate-limit] Hit rate limit on ${endpoint}, waiting 60s...`);
      await delay(60_000);
      return ghApi(endpoint); // retry once
    }
    // 404s and other errors — log and continue
    if (stderr.includes("404") || stderr.includes("Not Found")) {
      console.warn(`  [404] ${endpoint}`);
      return { ok: false, data: "" };
    }
    console.warn(`  [error] gh api failed for ${endpoint}: ${stderr.trim()}`);
    return { ok: false, data: "" };
  }

  await delay(RATE_LIMIT_DELAY_MS);
  return { ok: true, data: stdout };
}

async function ghApiJson<T>(endpoint: string): Promise<T | null> {
  const result = await ghApi(endpoint);
  if (!result.ok) return null;
  try {
    return JSON.parse(result.data) as T;
  } catch {
    console.warn(`  [parse-error] Failed to parse JSON from ${endpoint}`);
    return null;
  }
}

// Log download doesn't use --paginate and returns raw text
async function ghApiRaw(endpoint: string): Promise<string | null> {
  const proc = Bun.spawn(["gh", "api", endpoint], {
    stdout: "pipe",
    stderr: "pipe",
  });

  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  const exitCode = await proc.exited;

  if (exitCode !== 0) {
    if (stderr.includes("rate limit") || stderr.includes("403")) {
      console.warn(`  [rate-limit] Hit rate limit on ${endpoint}, waiting 60s...`);
      await delay(60_000);
      return ghApiRaw(endpoint);
    }
    if (stderr.includes("404") || stderr.includes("Not Found")) {
      console.warn(`  [404] ${endpoint}`);
      return null;
    }
    console.warn(`  [error] gh api failed for ${endpoint}: ${stderr.trim()}`);
    return null;
  }

  await delay(RATE_LIMIT_DELAY_MS);
  return stdout;
}

// ---------------------------------------------------------------------------
// Core Collection
// ---------------------------------------------------------------------------

interface CollectOptions {
  repo: string;
  count: number;
  output: string;
  since?: string;
  failedOnly: boolean;
}

async function collectRepo(opts: CollectOptions): Promise<number> {
  const { repo, count, output, since, failedOnly } = opts;
  const [owner, name] = repo.split("/");
  if (!owner || !name) {
    console.error(`Invalid repo format: ${repo} (expected owner/repo)`);
    return 0;
  }

  console.log(`\nCollecting from ${repo} (up to ${count} failed runs)...`);

  // 1. Fetch failed runs
  let endpoint = `repos/${owner}/${name}/actions/runs?status=failure&per_page=${count}`;
  if (since) {
    endpoint += `&created=>${since}`;
  }

  const runsResponse = await ghApiJson<{ workflow_runs: RunMeta[] }>(endpoint);
  if (!runsResponse?.workflow_runs) {
    console.error(`  Failed to fetch runs from ${repo}`);
    return 0;
  }

  const runs = runsResponse.workflow_runs.slice(0, count);
  console.log(`  Found ${runs.length} failed runs`);

  let totalJobs = 0;

  for (let i = 0; i < runs.length; i++) {
    const run = runs[i]!;
    console.log(`  Collecting run ${i + 1}/${runs.length} from ${repo}... (id: ${run.id})`);

    const runDir = join(output, name, String(run.id));
    const jobsDir = join(runDir, "jobs");
    await mkdir(jobsDir, { recursive: true });

    // Save run metadata
    const metadata = {
      id: run.id,
      sha: run.head_sha,
      branch: run.head_branch,
      event: run.event,
      created_at: run.created_at,
      conclusion: run.conclusion,
      workflow_name: run.name,
      html_url: run.html_url,
      repo,
    };

    await Bun.write(join(runDir, "metadata.json"), JSON.stringify(metadata, null, 2));

    // 2. Fetch jobs for this run (paginated — matrix workflows can exceed 30 jobs)
    const allJobs: JobMeta[] = [];
    let jobsPage = 1;
    while (true) {
      const jobsResponse = await ghApiJson<{ jobs: JobMeta[]; total_count: number }>(
        `repos/${owner}/${name}/actions/runs/${run.id}/jobs?per_page=100&page=${jobsPage}`
      );

      if (!jobsResponse?.jobs) {
        if (jobsPage === 1) {
          console.warn(`    Failed to fetch jobs for run ${run.id}`);
        }
        break;
      }

      allJobs.push(...jobsResponse.jobs);

      // If we got fewer than 100, we've reached the last page
      if (jobsResponse.jobs.length < 100) break;
      jobsPage++;
    }

    if (allJobs.length === 0) continue;

    const jobs = failedOnly
      ? allJobs.filter((j) => j.conclusion === "failure")
      : allJobs;

    console.log(`    ${jobs.length} ${failedOnly ? "failed " : ""}jobs (of ${allJobs.length} total)`);

    for (const job of jobs) {
      // Save job metadata
      const jobMeta = {
        id: job.id,
        name: job.name,
        conclusion: job.conclusion,
        status: job.status,
        started_at: job.started_at,
        completed_at: job.completed_at,
        html_url: job.html_url,
        steps: job.steps.map((s) => ({
          number: s.number,
          name: s.name,
          conclusion: s.conclusion,
          status: s.status,
        })),
      };

      await Bun.write(
        join(jobsDir, `${job.id}.json`),
        JSON.stringify(jobMeta, null, 2)
      );

      // 3. Download job logs
      const logs = await ghApiRaw(
        `repos/${owner}/${name}/actions/jobs/${job.id}/logs`
      );

      if (logs) {
        await Bun.write(join(jobsDir, `${job.id}.log`), logs);
        totalJobs++;
      } else {
        console.warn(`    Could not download logs for job ${job.id}`);
      }
    }
  }

  console.log(`  Done: ${runs.length} runs, ${totalJobs} job logs saved to ${join(output, name)}/`);
  return totalJobs;
}

// ---------------------------------------------------------------------------
// Batch Mode
// ---------------------------------------------------------------------------

async function collectBatch(configPath: string, output: string): Promise<void> {
  const configFile = Bun.file(configPath);
  if (!(await configFile.exists())) {
    console.error(`Batch config not found: ${configPath}`);
    process.exit(1);
  }

  const config = (await configFile.json()) as BatchConfig;
  if (!config.repos?.length) {
    console.error(`No repos found in ${configPath}`);
    process.exit(1);
  }

  console.log(`Batch collection: ${config.repos.length} repos`);

  let totalJobs = 0;
  for (const entry of config.repos) {
    const collected = await collectRepo({
      repo: entry.name,
      count: entry.count,
      output,
      since: entry.since,
      failedOnly: true,
    });
    totalJobs += collected;
  }

  console.log(`\nBatch complete: ${totalJobs} total job logs collected`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const args = parseCli();

  const output = args.output!;

  // Ensure output directory exists
  if (!(await exists(output))) {
    await mkdir(output, { recursive: true });
  }

  if (args.batch) {
    await collectBatch(args.batch, output);
    return;
  }

  if (!args.repo) {
    console.error("Error: --repo or --batch is required. Use --help for usage.");
    process.exit(1);
  }

  const count = args.count ? parseInt(args.count, 10) : 5;
  if (isNaN(count) || count < 1) {
    console.error("Error: --count must be a positive integer");
    process.exit(1);
  }

  await collectRepo({
    repo: args.repo,
    count,
    output,
    since: args.since,
    failedOnly: !args["all-jobs"],
  });
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
