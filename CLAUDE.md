# CI Culprit Scout — Agent Notes

This file is the lightweight agent-facing overview for the repo.

For the public project overview, use [README.md](./README.md).
For the current manual triage workflow, use [.claude/skills/ci-culprit-scout/SKILL.md](./.claude/skills/ci-culprit-scout/SKILL.md).

## Current Architecture

The project is a hybrid CI triage system:

- deterministic extraction and normalization in code
- optional PostHog memory and automation
- conservative deterministic `baseline-v1` events (runs in GitHub Actions, no LLM)
- richer agent-driven investigation for deeper final triage (`agent-v1`)

The active manual flow is the 6-tool investigation model documented in the main skill:

- `get-failed-run-context`
- `query-ci-history`
- `collect-intermittent-signals`
- `extract-commit-data`
- `deep-diff`
- `finalize-triage`

## Agent Rules

- Treat `.claude/skills/ci-culprit-scout/SKILL.md` as the source of truth for workflow/tool usage.
- Treat this file as a short orientation note, not a duplicate workflow spec.
- Prefer the GitHub-only path as baseline; PostHog is an enhancement, not a requirement.
- `baseline-v1` is the conservative deterministic lane and may emit `unknown`.
- `agent-v1` is the interactive agent-driven recorded verdict.

## Data governance note

Running `agent-v1` via Claude Code / Gemini CLI sends job logs, diffs, and error snippets to the LLM provider. See [README.md#-data-governance](./README.md#-data-governance) for details. Do not run `agent-v1` on repos with CI logs classified as confidential without explicit approval.

## Key Repo Areas

- `src/`
  - deterministic extraction, classification helpers, PostHog integration, reporting
- `scripts/ci/`
  - GitHub Action entry points (`baseline-v1` lane, no LLM)
- `.claude/skills/ci-culprit-scout/scripts/`
  - agent-facing CLI tools and wrappers (`agent-v1` lane)
- `evals/`
  - benchmark manifests, scoring, and collection scripts
- `test/`
  - unit, integration, and script coverage
- `.claude/hooks/`
  - `log-tool-call.sh` — PostToolUse hook, appends compact JSONL to `.claude/telemetry/tool-calls.jsonl`
  - `finalize-session.sh` — Stop hook, emits a `ci_triage_session` meta event to PostHog at session end
- `.claude/telemetry/`
  - Session-local JSONL logs (gitignored)
- `.claude/settings.json`
  - Hook wiring (PostToolUse + Stop)

## Skill routing

When the user's request matches an available skill, ALWAYS invoke it using the Skill
tool as your FIRST action. Do NOT answer directly, do NOT use other tools first.
The skill has specialized workflows that produce better results than ad-hoc answers.

Key routing rules:
- Product ideas, "is this worth building", brainstorming → invoke office-hours
- Bugs, errors, "why is this broken", 500 errors → invoke investigate
- Ship, deploy, push, create PR → invoke ship
- QA, test the site, find bugs → invoke qa
- Code review, check my diff → invoke review
- Update docs after shipping → invoke document-release
- Weekly retro → invoke retro
- Design system, brand → invoke design-consultation
- Visual audit, design polish → invoke design-review
- Architecture review → invoke plan-eng-review
- Save progress, checkpoint, resume → invoke checkpoint
- Code quality, health check → invoke health
