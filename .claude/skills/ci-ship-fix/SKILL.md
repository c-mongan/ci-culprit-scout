---
name: ci-ship-fix
description: >-
  When an agent-v1 investigation identifies a CODE_BREAK verdict with a clear
  culprit file and line, this skill drafts a PR-ready fix brief. Only runs on
  high-confidence verdicts with a single identifiable suspect commit.
---

# ci-ship-fix — draft a PR from a CODE_BREAK verdict

## When to use

After `finalize-triage` emits a verdict with all of:
- `classification: "CODE_BREAK"`
- `confidence: "high"` (never `medium` or `low`)
- Exactly one `culprit_sha` identified
- `error_file_paths` overlaps with `commit_file_paths` (the smoking-gun signal from `deep-diff`)

## When NOT to use

- Classification is INFRA, INTERMITTENT, or ENVIRONMENT — these are not fixable by a single file edit
- Confidence is medium/low — surface as a PR comment instead of a draft patch
- Multiple culprit commits identified — let a human decide
- `error_file_paths` is empty (unwinnable from logs alone)
- The culprit commit spans >5 files or >50 lines changed — downgrade to "suggest manual investigation"

## Step 1: Classify the fix shape

Map the extracted error to a fix type:

| Error type | Fix shape | Example |
|---|---|---|
| `NullPointerException` / `TypeError: null` / `AttributeError: 'NoneType'` | Restore a defensive check | `if (!user) return` |
| `ImportError` / `ModuleNotFoundError` | Restore a deleted dependency | Revert removal of import line |
| Assertion failure with `+`/`-` line change in culprit diff | Revert the specific line | Patch reversing the edit |
| Type error introduced by a signature change | Update callers OR revert the signature | Depends on blast radius — if >3 callers, revert |
| Test expectation mismatch (the test, not the code, was changed) | Revert the test change | Patch reversing the test edit |

## Step 2: Locate the exact line

Use the `get_full_diff` output already gathered by agent-v1's `deep-diff` tool:

```
src/auth.py
--- line 42 ---
- self.user = user
+ self.user = None
```

The "smoking gun" line is the one whose removal/edit produced the error signature. Confirm using the hash from `error-signature.ts` — the pre-change behavior should match what the test expects.

If you cannot identify a single smoking-gun line from the diff, **stop and surface as a comment**. Do not guess.

## Step 3: Draft the PR brief

Output this exact structure (Markdown, ready to paste into `gh pr create --title ... --body`). Note the outer fence uses 4 backticks so the nested ` ```diff ` block stays inside it:

````markdown
## Fix: <short-description derived from error type + file>

**Culprit commit:** `<sha>` by `<author>` (`<YYYY-MM-DD>`)
**Failing test(s):** `<test_name_list>`
**Error signature:** `<sha256-prefix>`
**Run:** <run_url>

### Diff

```diff
  def __init__(self, user):
-     self.user = None
+     self.user = user
```

### Why this fix

<one-paragraph explanation tracing from the error stack trace to the change, in plain language>

### Verification

- [ ] `<test_name>` should pass after this change
- [ ] No behavior change for the happy path
- [ ] CI re-run triggered from culprit branch
````

## Step 4: Hand off to the human

**Do not run `gh pr create` automatically.** Emit the brief as the skill output. The human applies, modifies, or rejects. The skill's job is drafting, not merging.

## Guardrails

- If the culprit commit spans >5 files or >50 lines changed, downgrade to "suggest manual investigation" and emit the fix shape without a draft patch
- Never guess at test expectations — only quote what's in the failing test output
- Never propose a fix in a file you didn't read first (use `opensrc` for library code or `Read` for first-party)
- Never @-mention the commit author in the draft — use their display name as plain text
- If `error_file_paths` does not overlap with `commit_file_paths`, the smoking-gun signal is weak — downgrade to a comment
