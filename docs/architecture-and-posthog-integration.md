# Architecture & PostHog Integration

This document outlines the current architecture of the CI Culprit Scout agent, breaking down the "What" and "Why" of the core agent flow alongside the optional PostHog integrations at each stage.

The project is designed as a two-path system:

- **Baseline Triage (`baseline-v1`):** A deterministic TypeScript script intended to be executed by the bundled **GitHub Action** workflow when any CI run fails. No LLM is involved. It runs in ~2 seconds, classifies obvious infra/environment failures, and ships a baseline event to PostHog. If it can't prove the cause, it safely emits `unknown`.
- **Agent investigation (`agent-v1`):** The interactive investigation path, triggered when a **developer asks a coding agent** (Claude Code, Gemini CLI, Codex, GitHub Copilot-style workflow) to triage a failure. Uses the same deterministic extraction plus LLM reasoning for a full root-cause verdict.

Both paths share the same deterministic extraction layer in `src/`. The `baseline-v1` entry points live at `scripts/ci/auto-triage-to-posthog.ts` and `scripts/ci/ship-job-log-to-posthog.ts` — the bundled GitHub Action workflow calls them directly via `bun run`, bypassing the AI agent entirely.

PostHog moves throughout the flow from being a simple metrics trigger to a persistent memory database using HogQL and, optionally, an automation target.

---

## Phase 1: The Trigger

### The Agent Flow
*   **What:** A CI build fails. The agent is triggered to start investigating.
*   **Why:** Developers hate context-switching to figure out if a build failed because of their code or a random network timeout. We need to catch the failure the moment it happens.

### PostHog Integration
*   **Integration:** `ci-metrics-job` Event.
*   **Status:** *Optional (but recommended).*
*   **What:** A GitHub Action sends a baseline event to PostHog stating "Job X failed on Branch Y."
*   **Why:** Even before the AI does anything, this gives the team a baseline metric for failure rates and queue times in PostHog Product Analytics.

---

## Phase 2: Data Extraction & Log Parsing

### The Agent Flow
*   **What:** Deterministic TypeScript scripts fetch the raw CI logs, strip out ANSI color codes/timestamps, filter out false positives (like passing tests), and extract the exact error block.
*   **Why:** LLMs are bad at reading 10,000 lines of raw text. They hallucinate and waste tokens. We must extract only the high-signal failure data using traditional code.

### PostHog Integration
*   **Integration:** PostHog Logs Ingestion.
*   **Status:** *Optional (but the key to scaling).*
*   **What:** Shipping the raw failed job logs directly into PostHog Logs.
*   **Why:** GitHub logs expire and the GitHub API is slow. By using PostHog Logs, we create a durable, easily queryable log history that doesn't disappear.

---

## Phase 3: Signal Collection (The Flaky Detector)

### The Agent Flow
*   **What:** The agent hashes the error to create a "Signature," checks if the job was retried, and looks at the recent history of this specific job.
*   **Why:** To determine if an error is `INTERMITTENT` (a flaky test), you cannot look at one run in isolation. You have to look at the history of that error across the whole repo.

### PostHog Integration
*   **Integration:** HogQL API Queries.
*   **Status:** *Optional (fallback to GitHub API).*
*   **What:** Using HogQL to query the PostHog database: *"Has this exact Error Signature happened on different git SHAs in the last 90 days?"*
*   **Why:** This transforms PostHog from a "dumb metrics sink" into the **persistent memory layer** for the AI agent. PostHog's database is vastly faster and more flexible for this cross-run analysis than the GitHub API.

---

## Phase 4: Commit & Diff Analysis

### The Agent Flow
*   **What:** The agent compares the file paths mentioned in the error logs against the actual files changed in the specific Pull Request diff.
*   **Why:** If an error happens in `frontend/button.tsx` but the PR only touched `backend/auth.py`, it's a massive signal that the test is flaky or it's an infrastructure issue, rather than a `CODE BREAK`.

### PostHog Integration
*   **Integration:** None.
*   **Why:** This is purely Git/GitHub domain logic. PostHog shouldn't store code diffs.

---

## Phase 5: Classification & Investigation

### The Agent Flow
*   **What:** The system now has two classification paths:
    - **Deterministic `baseline-v1`**: emits a conservative baseline `ci-failure-analysis` verdict for dashboards and memory. It confidently buckets obvious `INFRA`, `ENVIRONMENT`, and `INTERMITTENT` cases and emits `unknown` when it cannot prove the cause.
    - **Agent investigation `agent-v1`**: the model reasons over the structured data from previous steps (error context, history signals, commit evidence, diffs) and produces the deeper final judgment with explanation and fix guidance.
*   **Why:** Code is good at gathering facts and handling cheap, repeatable baseline cases. Models are good at weighing conflicting evidence, tracing causality through diffs, and explaining root causes in human language.

### PostHog Integration
*   **Integration:** `ci-failure-analysis` events can now be emitted from both paths using different `triage_version` values (`baseline-v1`, `agent-v1`).
*   **Why:** This lets dashboards and downstream automation separate cheap baseline memory from the deeper investigative verdict.

---

## Phase 6: Reporting & Workflow

### The Agent Flow
*   **What:** The agent generates a Markdown report with the culprit, the confidence score, and a suggested fix.
*   **Why:** To give the developer an immediate, actionable answer right where they work (in the PR or CLI).

### PostHog Integration
*   **Integration:** `ci-failure-analysis` Event & CDP Workflows.
*   **Status:** **Optional enhancement, but central to the product story.**
*   **What:** Sending the structured payload (classification, culprit when available, confidence, error signatures, triage version) into PostHog.
*   **Why:** This is where the product layer becomes operational. With this data in PostHog, you can build dashboards showing which workflows are flakiest, which infra issues cost the most time, how often `unknown` appears, and which failures deserve manual escalation.

---

## Phase 7: Automation Layer (CDP Destinations)

### The Agent Flow
*   **What:** Once triage events are flowing into PostHog, the system can react to them automatically using PostHog's CDP (Customer Data Platform) Destinations.
*   **Why:** Humans shouldn't have to poll dashboards to learn about confident code breaks. The system should push notifications to the right channel the moment a high-confidence verdict is recorded.

### PostHog Integration
*   **Integration:** CDP Destinations (Slack, Webhook, Teams, Email).
*   **Status:** *Optional (but the natural end-state of the pipeline).*
*   **What:** A PostHog CDP Destination filters incoming `ci-failure-analysis` events by `classification = code-break` and `confidence = high`, then fires a Slack message (or webhook) with the culprit SHA, repo, author, and suggested fix. Works with both `baseline-v1` and `agent-v1` events since they share the same event schema.
*   **Why:** This closes the loop from "CI broke" to "the right person knows, with context, in seconds" — without any external orchestration, cron jobs, or glue code. PostHog becomes both the memory layer and the notification layer. See [docs/posthog-setup-guide.md](posthog-setup-guide.md) section 3 for the full setup walkthrough.
