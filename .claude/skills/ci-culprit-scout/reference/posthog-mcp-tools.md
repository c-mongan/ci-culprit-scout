# PostHog MCP Tools Reference

Tools are prefixed `mcp__posthog__` when called from Claude. Only use tools listed in your skill's `allowed-tools` frontmatter.

## Running Queries via MCP

Prefer MCP over curl when available. Falls back to GitHub CLI or curl if MCP not loaded.

```
Tool: mcp__posthog__query-run
Input: { "query": { "kind": "HogQLQuery", "query": "SELECT ... FROM events WHERE ..." } }
```

```
Tool: mcp__posthog__query-generate-hogql-from-question
Input: { "question": "What's the failure rate for backend-test this week?" }
```

The natural language tool generates the HogQL and runs it — useful when you're not sure of the exact schema.

## Querying

| Tool | Input | Use case |
|------|-------|----------|
| `query-run` | `{ query: { kind: "HogQLQuery", query: "..." } }` | Run any HogQL query |
| `query-generate-hogql-from-question` | `{ question: "..." }` | Natural language → HogQL |
| `event-definitions-list` | `{}` | List all event types (verify events are flowing) |
| `properties-list` | `{ event_type: "ci-failure-analysis" }` | List properties for an event type |

## Alerting

| Tool | Input | Use case |
|------|-------|----------|
| `alert-create` | `{ insight: <id>, condition: {...}, threshold: {...} }` | Create failure rate alerts |
| `alert-list` | `{}` | List existing alerts |
| `alert-simulate` | `{ insight: <id> }` | Test if alert would fire |

## Dashboards & Insights

| Tool | Input | Use case |
|------|-------|----------|
| `dashboard-create` | `{ name: "...", description: "..." }` | Create CI health dashboards |
| `dashboard-get` | `{ id: <id> }` | Read dashboard data |
| `dashboards-get-all` | `{}` | List all dashboards |
| `insight-create-from-query` | `{ query: {...}, name: "..." }` | Save a HogQL query as insight |
| `insights-get-all` | `{}` | List all insights |

## Annotations

| Tool | Input | Use case |
|------|-------|----------|
| `annotation-create` | `{ content: "CI failure: infra — Backend Tests on acme/api (abc1234)", date_marker: "2026-03-21T14:00:00Z", scope: "project" }` | Mark failures on PostHog timeline |

## CDP (Slack/Webhook)

| Tool | Input | Use case |
|------|-------|----------|
| `cdp-functions-create` | `{ name: "...", type: "destination", ... }` | Create Slack/webhook destinations |
| `cdp-functions-list` | `{}` | List existing CDP functions |

## Experiments & Surveys

| Tool | Input | Use case |
|------|-------|----------|
| `experiment-create` | `{ name: "...", feature_flag_key: "..." }` | A/B test classification strategies |
| `experiment-results-get` | `{ id: <id> }` | Get experiment results |
| `survey-create` | `{ name: "...", questions: [...] }` | "Was this triage helpful?" feedback |

## Data Warehouse

| Tool | Input | Use case |
|------|-------|----------|
| `warehouse-saved-queries-create` | `{ name: "...", query: {...} }` | Create saved/materialized queries |
| `warehouse-saved-queries-materialize-create` | `{ id: <id> }` | Materialize a saved query |

## Skill-to-Tool Mapping

Each skill only sees its allowed tools:

| Skill | Tools |
|-------|-------|
| ci-culprit-scout | `query-run`, `query-generate-hogql-from-question`, `annotation-create` |
| ci-health | `query-run`, `query-generate-hogql-from-question`, `insights-get-all`, `dashboard-get`, `alert-list`, `cohorts-list` |
| ci-instrument | `alert-create`, `dashboard-create`, `insight-create-from-query`, `cdp-functions-create`, `event-definitions-list` |
| ci-eval | `query-run`, `experiment-create`, `experiment-results-get`, `survey-create`, `insight-create-from-query` |
