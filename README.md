# 🕵️ CI Culprit Scout — AI-assisted CI triage on top of PostHog

Turn failed CI runs into structured events, durable logs, and history-aware triage.

When a build breaks, this system extracts high-signal failure data, records it in PostHog, and classifies the failure as **infra**, **intermittent**, **environment**, or **code break** — then tells you what to do about it.

**Why this exists:** to test whether CI failure investigation can become a PostHog-native workflow instead of a pile of logs, retries, and guesswork.

**Current state:** a technical prototype. The benchmark proves the approach works on known cases (87.6% on 89 proven cases across 27 repos). True production viability would come from running on live CI/CD pipelines over time.

![CI Culprit Scout Architecture](docs/diagrams/architecture.svg)

## Two investigation paths

| Path | What it does | Runtime | Cost |
|---|---|---:|---:|
| **`baseline-v1`** (GitHub Action) | Deterministic triage for obvious failures | ~2s | ~$0 |
| **`agent-v1`** (Coding Agent) | Deeper investigation with history + LLM reasoning | ~30s | ~$0.02 |

Both share the same extraction layer. The baseline path catches obvious infra/environment issues cheaply. The agent path is the interesting part — it uses PostHog as memory, checks error signature recurrence via HogQL, compares diffs against error file paths, and reasons about root cause before recording the verdict back to PostHog.

---

## Architecture

**Code gathers facts. The model makes judgments.** Dumping 10,000 lines of CI logs into an LLM leads to hallucination and wasted tokens. We extract high-signal data deterministically first, then use a model only where reasoning is needed.

The system runs as a **two-part workflow**:

| | Baseline Triage (`baseline-v1`) | Agent investigation (`agent-v1`) |
|---|---|---|
| **Trigger** | Automatic — GitHub Action fires on any failed CI run | Manual — developer asks the coding agent to investigate |
| **Brain** | Deterministic TypeScript only (zero LLM calls) — could upgrade to a nano-class model like [GPT-5.4 Nano](https://openai.com/index/introducing-gpt-5-4-mini-and-nano/) for pennies | Deterministic extraction + LLM reasoning |
| **Speed / Cost** | ~2 seconds, ~$0 (regex) or ~$0.001 (nano model) | ~30 seconds, ~$0.02 |
| **Outputs** | `INFRA`, `ENVIRONMENT`, or `unknown` | Full classification + root cause + suggested fix |
| **Where it runs** | GitHub Actions runner via the bundled example workflow (`.github/examples/`) | Developer's terminal (Claude Code / Gemini CLI) |

> **Future: Nano-model upgrade path.** The baseline triage currently uses pure regex for classification — fast and free, but limited to known patterns. A natural upgrade is swapping the regex classifier for a nano-class model like [GPT-5.4 Nano](https://openai.com/index/introducing-gpt-5-4-mini-and-nano/) (~$0.001/call). This would catch ambiguous failures that regex misses while keeping latency under 3 seconds and cost near zero — effectively eliminating most `unknown` verdicts without needing the full agent investigation path.

## 🕵️‍♂️ The Agent Deep Dive: Step-by-Step Reasoning

When a developer triggers **the agent investigation path (`agent-v1`)**, the agent executes a disciplined investigation. It doesn't just "read the log"—it reconstructs the crime scene using PostHog as its primary memory.

### The Investigation Sequence

```mermaid
sequenceDiagram
    participant D as Developer
    participant A as Agent (Claude/Gemini)
    participant TS as TypeScript Tools (src/)
    participant PH as PostHog (Logs/HogQL)
    participant GH as GitHub API

    D->>A: "Why did CI fail?"
    A->>PH: get_failed_run_context (PostHog Logs first)
    PH-->>A: Structured Error Contexts (##[error] + 200 lines)
    A->>TS: Hash Error Signature (error-signature.ts)
    TS-->>A: sha256(error_template)
    A->>PH: query_ci_history (HogQL)
    PH-->>A: "Seen 5 times on 3 branches in 90 days"
    Note over A: Signal: Likely INTERMITTENT
    A->>GH: get_commit_signals (File overlap check)
    GH-->>A: Suspect: Commit abc by Alice (touches auth.py)
    A->>GH: get_full_diff (deep-diff.ts)
    GH-->>A: Line 42: - self.user = user | + self.user = None
    Note over A: Signal: Confirmed CODE_BREAK
    A->>D: Markdown Report + Suggested Fix
    A->>PH: finalize_triage (Record agent-v1 event)
```

---

### Step-by-Step Breakdown

#### Step 1: Fact Extraction (The Context Engine)
*   **What:** Uses `deep-logs.ts` to identify `##[error]` markers and grab a precise context radius.
*   **Why:** LLMs fail when buried in noise. We prune 10,000 lines of setup logs into high-signal error blocks.
*   **ELI5:** *The detective brushes for fingerprints instead of photographing the whole city.*
*   **🦔 PostHog Touchpoint:** **PostHog Logs**. We query PostHog first; it's 10x faster and more durable than the GitHub API.

#### Step 2: Signature Hashing (The Memory Key)
*   **What:** `error-signature.ts` strips timestamps/hex-addresses to create a stable hash.
*   **Why:** You can't detect a "flaky test" unless you can recognize the *same* error from three weeks ago.
*   **ELI5:** *We give the error a 'Name' so we can look it up in our records.*
*   **🦔 PostHog Touchpoint:** **HogQL Memory**. This signature is the primary key for historical lookups.

#### Step 3: Historical Recon (Intermittent Detection)
*   **What:** Calls `get_intermittent_signals` to check retry status and historical frequency.
*   **Why:** This is the "Flakiness Moat." It prevents the agent from falsely blaming developers for infra blips.
*   **ELI5:** *We check: "Is this robot known for breaking down, or is this a new problem?"*
*   **🦔 PostHog Touchpoint:** **Group Analytics**. We slice failure history by `$groups.repo` and `$groups.ci_job`.

#### Step 4: Diff-Aware Suspect Ranking
*   **What:** Compares files in the error stack trace against files changed in the PR commits.
*   **Why:** Heuristic narrowing. If the error is in `Auth.js` and you changed `Auth.js`, you are the prime suspect.
*   **ELI5:** *We check who was in the building when the brick was thrown.*

#### Step 5: Causal Proof (Reading the Diff)
*   **What:** Uses `get_full_diff` to find the "Smoking Gun" (e.g., a deleted null check).
*   **Why:** Overlap $\neq$ Causality. The agent must *reason* why the code change broke the test.
*   **ELI5:** *The detective reads the suspect's diary to find the motive.*

#### Step 6: Final Synthesis & Recording
*   **What:** Pipes final JSON to `finalize_triage` for report rendering and event capture.
*   **Why:** Triage is useless if it's not captured. We need to measure "Agent Accuracy" over time.
*   **ELI5:** *We write the report and file it in the master cabinet.*
*   **🦔 PostHog Touchpoint:** **Custom Events**. Every `agent-v1` event feeds your "Agent Performance" dashboard.

---

## 🏗️ Architecture: The "Smart vs Dumb" Divide

This repo isn't just an AI script; it is **CI intelligence built on top of PostHog**. We treat PostHog as the long-term memory layer for the AI.

**Why PostHog instead of building standalone?**
- **Zero Infrastructure:** PostHog provides the event pipeline, OTLP log ingestion, HogQL query engine, and dashboarding out of the box. Building this standalone means rebuilding all of that.
- **Network Effects:** For GitHub Actions users, adoption can start from a single example workflow. No new app-side SDK is required.
- **The Developer Platform Story:** PostHog is evolving from product analytics to a developer platform (Error Tracking, Logs, Session Replay). CI Observability is the natural next step.

### How the Integration Works

Every investigation touches four PostHog products:

| PostHog Product | What we send | When |
| --- | --- | --- |
| **Logs** (OTLP) | Raw CI job logs with branch, SHA, workflow, actor metadata | Both lanes — GitHub Action + agent investigation |
| **Error Tracking** (`$exception`) | Extracted CI errors with type classification and signature fingerprint | Agent lane — extraction-phase candidates + the agent's explicit `primaryError` selection |
| **Events** (`ci-failure-analysis`) | Classification verdict with 20+ properties (confidence, culprit, run URL, job counts, investigation duration) | Both lanes |
| **HogQL** | Flaky detection queries: "Has this error signature appeared on different SHAs in the last 90 days?" | Agent lane (read path) |

With this data you can build dashboards, set up **CDP Destinations** to auto-Slack on high-confidence code breaks (see [docs/posthog-setup-guide.md](docs/posthog-setup-guide.md) section 3), and query cross-run failure patterns with HogQL.

### The Feedback Loop

Every investigation leaves a complete trail in PostHog:

```
Agent investigates failure
  ├── Raw job logs         → PostHog Logs (OTLP)
  ├── Extracted errors     → PostHog Error Tracking (source: extraction)
  ├── Agent's chosen primary error → PostHog Error Tracking (source: agent, includes selection reason)
  └── Final verdict        → PostHog Events (ci-failure-analysis)
```

- **`baseline-v1`** (GitHub Action): ships logs + verdict. Zero-cost, deterministic.
- **`agent-v1`** (CLI agent): ships logs + all extracted errors + an explicit agent-chosen `primaryError` + enriched verdict. Best-effort — skips gracefully if `POSTHOG_PROJECT_TOKEN` isn't set.

Every verdict event carries 20+ properties: `classification`, `confidence`, `culprit_sha`, `error_signatures`, `triage_version`, `html_url`, `failed_job_count`, `investigation_duration_ms`, `log_source`, and more.

### 📊 Benchmark Dashboard Prototype

The project includes a PostHog dashboard seeded from the canonical 89-case benchmark subset across 27 open-source repos (pytorch, next.js, grafana, deno, TypeScript, React, and more).

The benchmark cases are real, but the seeding script still synthesizes some dashboard fields such as timestamps and a few presentation-oriented properties. Treat this as a demo/dashboard bootstrap, not a replay of untouched production telemetry.

The benchmark headline is **87.6% (78/89)** on the canonical proven subset, but that number needs context:

- strongest on `CODE_BREAK` and `INTERMITTENT`
- currently weak on `ENVIRONMENT` and `INFRA`
- best read as a prototype benchmark for the current workflow-history policy, not a universal CI accuracy claim

Current per-class breakdown:

- `CODE_BREAK`: `41/41`
- `INTERMITTENT`: `36/36`
- `ENVIRONMENT`: `1/11`
- `INFRA`: `0/1`

> **Important caveat:** These numbers come from a curated benchmark of publicly provable cases (git reverts, same-SHA retries, fix commits). Real production CI/CD pipelines would surface a much wider distribution of failure types — more ENVIRONMENT and INFRA cases, noisier logs, longer commit ranges, and edge cases the current extraction layer hasn't seen. True accuracy and viability numbers would only come from running this on a live production pipeline over weeks, building up the historical intelligence in PostHog that the flaky detection and trend analysis depend on. The benchmark proves the approach works on known cases; production deployment would test whether it generalises.

See [docs/canonical-benchmark.md](docs/canonical-benchmark.md) for the benchmark source of truth and scoring caveats.
See [docs/benchmark-evidence-index.md](docs/benchmark-evidence-index.md) for direct links from the scored benchmark subset back to the underlying public runs, commits, and PRs.

| Insight | What it shows |
|---|---|
| **History-Aware Policy** | 78/89 correct (87.6%) — the canonical benchmark score |
| **Classification Breakdown** | Pie chart: code-break vs intermittent vs environment vs infra |
| **Path Comparison** | Table: baseline-v1 vs agent-v1 side by side |
| **Failures by Repo** | Bar chart: which repos generate the most failures |
| **Classification by Lane** | Stacked bar: weekly trend of classification types |
| **Confidence Distribution** | Pie chart: high / medium / low confidence split |

To seed the dashboard with benchmark data:

```bash
# Seed PostHog with 89 proven cases × 2 lanes = 178 events
bun run scripts/seed-posthog-from-benchmark.ts

# Dry-run to preview without sending
bun run scripts/seed-posthog-from-benchmark.ts --dry-run
```

---

## 🚀 Quick Start

```bash
# Install
bun install

# Run tests
bun test

# Triage a failure
# Example: say "CI is broken on <repo>" in Claude Code or Gemini CLI
```

## What This Prototype Proves

The strongest claim this repo makes today is not “perfect CI diagnosis.” It is that deterministic extraction plus PostHog as a memory layer is a plausible workflow for triaging CI failures, tracking recurrence, and separating likely code breaks from intermittent behavior.

The result is a working prototype, not a finished product. That is intentional. It is meant to test the shape of the idea, show the strongest signals, and make the remaining gaps obvious.

## 🧰 Agent Skills

| Skill | Trigger | What it does |
|-------|---------|-------------|
| `/ci-culprit-scout` | "CI is broken", paste a CI log, "why did this fail" | Triage a specific failure — classify, find culprit, suggest fix |
| `/ci-health` | "how is CI doing", "find flaky tests", "failure rate" | Analyze CI trends, failure rates, flaky test detection |
| `/ci-ground-truth` | "find ground truth cases", "expand the benchmark" | Mine repos for provable cases (reverts, retries, flaky fixes) |
| `/ci-instrument` | "set up CI monitoring", "add PostHog to CI" | Create GitHub Action to send CI events to PostHog |
| `/ci-eval` | "how accurate is the agent", "run the eval" | Benchmark triage accuracy against labeled failures |
| `/ci-intake` | New failure arrives (run URL, PR, log paste, webhook) | Normalize messy input into structured investigation input before the 6-tool investigation runs |
| `/opensrc` | Error points into a third-party library (node_modules, site-packages, vendor/) | Fetch real source code of npm / PyPI / crates / GitHub packages for deep context |
| `/ci-ship-fix` | High-confidence CODE_BREAK verdict with a single culprit | Draft a PR-ready fix brief with exact file, line, and diff |
| `/ci-slack-triage` | High-confidence verdict worth broadcasting | Format and POST verdict to a Slack channel via webhook |
| `/ci-html-report` | Need to share a verdict outside PostHog | Render a self-contained HTML dossier (inline CSS, print-friendly) |
| `/ci-escalation` | Systemic infra failure pattern detected (≥20 recurrences) | Generate a structured escalation brief for the platform team |
| `/ci-kb-flaky` | Flaky-test history has accumulated for a repo | Generate a "known flaky tests" KB doc from PostHog history |

## 📊 Classification Types

| Type | What it means | Agent says |
|------|--------------|-----------|
| `INFRA` | CI environment broke (Docker, network, OOM) | "Retry it — not your fault" |
| `INTERMITTENT` | Passes sometimes, fails other times | "Flaky test — track and fix the race condition" |
| `ENVIRONMENT` | Config/tooling issue (missing dep, format) | "Fix the setup — run `ruff format auth.py`" |
| `CODE BREAK` | Someone's commit broke the tests | "Commit abc1234 by Alice broke pipeline.py — here's the fix" |

> **Note:** The `baseline-v1` baseline defaults to `unknown` if it cannot prove infra, environment, or intermittent behavior. `unknown` is a handoff signal, not the final agent-investigation verdict.

---

## 📚 Documentation & Project Structure

Start with [docs/README.md](docs/README.md) for the canonical docs set, including setup guides and canonical benchmark results.

**Environment variables:**
- Local `bun run ...` scripts load `.env` automatically.
- `POSTHOG_API_KEY`: Personal API key (`phx_...`) for MCP/HogQL queries.
- `POSTHOG_PROJECT_TOKEN`: Project token (`phc_...`) for event and OTLP log ingestion.
- `POSTHOG_PROJECT_ID`: Numeric ID used by the query API fallback.

### 🧪 Test Suite & Eval Pipeline

The evaluation corpus is built from **107 provably classified CI failures** across 29 public repos. Every case has independent evidence — a git revert, a same-SHA retry, or a fix commit — proving the classification without LLM judgment.

The current canonical benchmark headline is **87.6% (78/89)** on a curated 89-case subset across 27 repos using the history-aware policy. That number is real, but it is not a blind replay of all historical CI runs and it is not equally strong across all classes. See [docs/canonical-benchmark.md](docs/canonical-benchmark.md) for the exact scorecard and caveats, [docs/benchmark-evidence-index.md](docs/benchmark-evidence-index.md) for direct evidence links, and [docs/proven-ground-truth.md](docs/proven-ground-truth.md) for the full dataset.

```bash
bun run eval:proven-benchmark
bun run evals/collect.ts --repo pytorch/pytorch --count 10
```

**Unit & Integration Tests:**
```bash
$ bun test
354 pass, 0 fail, 1478 expect() calls
```
Coverage includes log parsing, noise reduction, 25 core infra patterns, diff-aware overlap logic, HogQL queries, and end-to-end pipelines.

### 📁 Codebase Layout

```text
scripts/ci/                                # ← GitHub Action entry points (no LLM)
  auto-triage-to-posthog.ts               # Baseline Triage triage
  ship-job-log-to-posthog.ts              # Ship raw logs to PostHog via OTLP
.github/examples/
  posthog-ci-memory.yml                    # Example GitHub Action workflow
.claude/
  agents/ci-culprit-scout.md              # Agent brain (reasoning + worked examples)
  skills/ci-culprit-scout/
    SKILL.md                              # coding agent workflow (6-tool investigation)
    scripts/                              # coding agent investigation tools
src/                                   # Shared deterministic code (both lanes)
  extractors/                          # Data collection layer
    log-structure.ts                   # CI step extraction + multi-job correlation
    commit-signals.ts                  # Commit data + diff-aware relevance
    retry-signals.ts                   # Retry-proves-intermittent detection
  classifiers/
    infra.ts                           # 25 core infra regex patterns
    auto-triage.ts                     # Baseline Triage logic
  posthog/
    recorder.ts                        # PostHog event capture + $groups
    logs.ts                            # OTLP payload formatting
  utils/
    log-parser.ts                      # Error extraction + false-positive filtering
    error-signature.ts                 # Error normalization + hashing
test/                                  # 317 tests across 39 files
```

## Why PostHog?

PostHog is optional. The GitHub-only path works without it. When it is configured, it adds:

- **Memory:** every triage becomes an event, so the agent can check whether the same error signature has failed before.
- **Querying:** HogQL over CI history, without running a separate database.
- **Dashboards and alerts:** using PostHog's existing tools.

See [docs/architecture-and-posthog-integration.md](docs/architecture-and-posthog-integration.md) for the detailed flow.

## 🔒 Data governance

When running `baseline-v1` (GitHub Action, deterministic): no data leaves the runner except the PostHog events and OTLP logs you've configured. Zero LLM calls, zero third-party data flow.

When running `agent-v1` (developer terminal via Claude Code / Gemini CLI): job logs, commit diffs, and error snippets are sent to the LLM provider as part of the investigation. This means:

- **With Claude Code:** data flows through Anthropic's API per [Claude Code's data usage policy](https://code.claude.com/docs/en/data-usage). Set `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` to stop telemetry.
- **With Gemini CLI:** data flows through Google's Gemini API. Consult Google's terms.
- **With either:** data also flows to PostHog (logs, errors, events) via your configured tokens.

For internal deployments at an org that treats CI logs as sensitive, the `baseline-v1` lane alone provides most of the signal without any LLM data flow. The `agent-v1` lane should only be run with explicit developer consent on the repos they're investigating.

**Claude Code hooks:** this repo ships hooks in `.claude/settings.json` that log Claude Code tool calls to `.claude/telemetry/` (git-ignored) and, at the end of a session, send a summary event to PostHog using the `POSTHOG_PROJECT_TOKEN` in your own `.env`. With no token set, nothing is sent. Remove the hooks from `.claude/settings.json` if you don't want them.

## License

MIT. See [LICENSE](LICENSE).
