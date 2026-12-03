---
name: opensrc
description: >-
  Fetch real source code of npm, PyPI, or crates packages (or GitHub repos)
  into a local cache for deep implementation context. Use when a CI stack trace
  points into a third-party library and the error is not a known baseline pattern.
---

# opensrc — fetch package source code

## When to use

- A CI stack trace points into a third-party library (node_modules, site-packages, vendor/) and the error is not a known pattern
- Root cause requires reading the library's internals, not just its API surface
- Docs are insufficient or outdated and you need ground truth
- A flaky test fails inside a runner/framework (pytest, jest, vitest, gotestsum) and you need to verify whether it's the runner's bug or yours

## When NOT to use

- The failure is a known infra/environment pattern — run baseline-v1 classifiers first (src/classifiers/infra.ts)
- Context7 has the library's docs for the version in question — check those first
- The error is in your own repo's source — use `get_commit_signals` + `get_full_diff` instead
- You only need type signatures (use the installed package's .d.ts files)
- The package is already fetched — check with `opensrc list` first

## Supported package sources

| Source | Format | Example |
|--------|--------|---------|
| npm | `<package-name>` or `npm:<package>` | `posthog-js` |
| PyPI | `pypi:<package>` | `pypi:posthog` |
| Crates | `crates:<crate>` | `crates:serde` |
| GitHub | `<owner>/<repo>` | `PostHog/posthog-js` |

## Workflow

### Step 1: Check if already fetched

```bash
npx opensrc list
```

If the package is already listed at the right version, skip to Step 3.

### Step 2: Fetch the package source

**The command is `opensrc path <package>`** — this fetches and prints the
local cache path:

```bash
npx opensrc path posthog-js
# → ~/.opensrc/repos/github.com/PostHog/posthog-js/1.367.0

npx opensrc path pypi:posthog
# → ~/.opensrc/packages/pypi/posthog/4.3.1

npx opensrc path PostHog/posthog-ios
# → ~/.opensrc/repos/github.com/PostHog/posthog-ios/...
```

The output is the **absolute path** to the cached source. Use this path
to read files in subsequent steps.

### Step 3: Locate and read key source files

The cache lives under `~/.opensrc/` (global cache, NOT in the project directory).

```bash
# Get the path and explore it
SRC=$(npx opensrc path posthog-js)
ls "$SRC/src/"
```

For npm packages — find entry points:

```bash
SRC=$(npx opensrc path posthog-js)
cat "$SRC/package.json" | python3 -c "
import sys, json
pkg = json.load(sys.stdin)
for key in ['main', 'module', 'exports', 'source']:
    if key in pkg:
        print(f'{key}: {json.dumps(pkg[key], indent=2)}')
"
```

Then use the **Read** tool to inspect source files, or **Glob** to explore:

```
Glob: ~/.opensrc/repos/github.com/PostHog/posthog-js/*/src/**/*.ts
```

### Step 4: Report what's available

After fetching, briefly tell the operator:
- What package/version was pulled
- Where the source lives (the path returned by `opensrc path`)
- Key entry points found

### Step 5: Clean up when done

```bash
# Remove a specific package
npx opensrc remove posthog-js

# Remove all cached sources
npx opensrc clean
```

## Common patterns for PostHog support

```bash
# Investigate posthog-js capture/autocapture internals
npx opensrc path posthog-js

# Read Python SDK's event batching logic
npx opensrc path pypi:posthog

# Investigate iOS SDK
npx opensrc path PostHog/posthog-ios

# Investigate Android SDK
npx opensrc path PostHog/posthog-android
```

## Important notes

- Source is cached globally at `~/.opensrc/` — not in the project directory
- The project's `opensrc/` gitignore entry is for legacy compatibility
- opensrc does **shallow clones** (`--depth 1`) so fetches are fast
- If the package is installed locally, opensrc matches that exact version
- Always clean up after investigation to keep disk usage low
