---
name: ci-ground-truth
description: Use when someone wants to find provable CI failure classifications from git history, build ground truth datasets, or says "find ground truth cases." Also fires on "build eval dataset", "find reverts", "find flaky fixes", "collect labeled failures", or "expand the benchmark." This skill automates finding provable cases (reverts, retries, fix-flaky commits) from any repo's git history.
context: fork
agent: ci-culprit-scout
allowed-tools: Bash, Read, Grep, Glob, WebSearch, WebFetch
---

# CI Ground Truth — Automated Provable Case Discovery

Find provable CI failure classifications from a repo's git history. Each discovered case has independent evidence (revert, retry, or fix commit) proving the classification without LLM judgment.

## What it finds

| Proof type | Pattern | Classification | Confidence |
|------------|---------|----------------|------------|
| `revert` | Commit A was reverted → A broke something | CODE_BREAK | definitive |
| `same_sha_retry` | Run X failed, run Y (retry on same SHA) passed | INTERMITTENT | definitive |
| `fix_commit` | Commit message says "fix flaky", "skip flaky", "deflake", etc. | INTERMITTENT | high |

## Script

Located at `${CLAUDE_SKILL_DIR}/scripts/find-ground-truth.ts`. Run via `bun run`.

### Usage

```bash
# Find ground truth cases in a repo
bun run .claude/skills/ci-ground-truth/scripts/find-ground-truth.ts \
  --repo pytorch/pytorch --count 100 --since 2026-01-01

# Deduplicate against existing ground truth file
bun run .claude/skills/ci-ground-truth/scripts/find-ground-truth.ts \
  --repo denoland/deno --count 50 \
  --ground-truth evals/proven-ground-truth.json

# Summary format instead of JSON
bun run .claude/skills/ci-ground-truth/scripts/find-ground-truth.ts \
  --repo rails/rails --count 50 --format summary
```

### Input

| Flag | Required | Description |
|------|----------|-------------|
| `--repo` | Yes | GitHub repo in `owner/repo` format |
| `--count` | No | Max commits to scan (default: 50) |
| `--since` | No | Only look at commits after this date (YYYY-MM-DD) |
| `--ground-truth` | No | Path to existing ground truth JSON file for deduplication |
| `--format` | No | `json` (default) or `summary` |

### Output

JSON array of `ProvenCase` objects:

```typescript
interface ProvenCase {
  id: string;                    // kebab-case: repo-proofType-description
  repo: string;                  // owner/repo
  proof_type: "revert" | "same_sha_retry" | "fix_commit";
  proven_classification: "CODE_BREAK" | "INTERMITTENT";
  original_commit?: string;
  original_message?: string;
  revert_commit?: string;
  fix_commit?: string;
  failed_run_id: number | null;  // null until API lookup
  failed_run_url?: string;
  evidence: string;              // human-readable proof
  confidence: "definitive" | "high" | "medium";
  github_url: string;
}
```

## Workflow

### Stage 1: Discover cases

Run the script against target repos. Start with repos already in the ground truth file for expansion, then branch out to new repos.

```bash
# Expand existing repos
bun run .claude/skills/ci-ground-truth/scripts/find-ground-truth.ts \
  --repo denoland/deno --count 200 --ground-truth evals/proven-ground-truth.json

# Add new repos
bun run .claude/skills/ci-ground-truth/scripts/find-ground-truth.ts \
  --repo pytorch/pytorch --count 100
```

### Stage 2: Validate cases

Review each discovered case:
- For reverts: verify the revert was due to CI breakage (not feature rollback)
- For retries: confirm the retry passed on the same SHA
- For flaky fixes: read the commit to confirm it addresses test flakiness

### Stage 3: Enrich with run IDs

For each validated case, find the failed GitHub Actions run:

```bash
# Find runs associated with a commit
gh api "repos/{owner}/{repo}/actions/runs?head_sha={sha}" \
  --jq '.workflow_runs[] | select(.conclusion == "failure") | {id, name, conclusion}'
```

### Stage 4: Merge into ground truth

Append validated cases to `evals/proven-ground-truth.json`, then update the benchmark manifest at `evals/proven-benchmark.json`.

## Testable Pure Functions

The script exports pure functions for unit testing:

- `parseRevertMessage(message)` — Extract original PR/title from revert commit messages
- `parseFlakyFixMessage(message)` — Detect flaky-fix patterns in commit messages
- `generateCaseId(repo, proofType, description)` — Generate kebab-case IDs
- `isKnownCase(id, existingCases)` — Check for duplicates
- `classifyCommits(repo, commits, existingCases)` — Classify commits into ProvenCase objects

## Rules

1. Every case must have independent, verifiable evidence — no LLM judgment
2. Reverts are CODE_BREAK unless the revert message explicitly says it was a rollback for non-CI reasons
3. Retries (same SHA, attempt > 1) are always INTERMITTENT
4. Fix-flaky commits are INTERMITTENT with "high" confidence (not "definitive" — the commit message is a signal, not proof of the failure itself)
5. Always deduplicate against existing ground truth before adding
6. IDs are kebab-case: `{repoName}-{proofType}-{slug}`

## Related Skills

See also: /ci-eval (benchmark against ground truth), /ci-culprit-scout (triage a specific failure), /ci-health (CI trends)
