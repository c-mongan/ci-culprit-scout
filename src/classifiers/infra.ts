export interface InfraPattern {
  id: string;
  pattern: RegExp;
  category: string;
  confidence: number;
}

export interface InfraResult {
  category: string;
  confidence: number;
  matchedPattern: string;
  patternId: string;
}

// CORE patterns: high confidence, unambiguous infrastructure failures.
// When these match, it's almost certainly infra — not code.
const CORE_INFRA_PATTERNS: InfraPattern[] = [
  // Docker
  { id: "docker-rate-limit", pattern: /toomanyrequests.*rate limit/i, category: "docker-rate-limit", confidence: 0.95 },
  { id: "docker-pull-failed", pattern: /failed to pull image/i, category: "docker-pull", confidence: 0.9 },
  { id: "docker-manifest-unknown", pattern: /manifest unknown/i, category: "docker-pull", confidence: 0.85 },

  // Runner resources
  { id: "disk-full", pattern: /no space left on device/i, category: "disk-full", confidence: 0.95 },
  { id: "oom-direct", pattern: /out of memory|heap out of memory/i, category: "oom", confidence: 0.9 },
  // Require OOM in a failure context — bare "OOM" matches test suites that TEST OOM handling
  { id: "oom-kill", pattern: /\bOOM\b.*\b(kill(?:ed|er)?|error|fatal|crash|signal)\b|\b(kill(?:ed|er)?|signal)\b.*\bOOM\b/i, category: "oom", confidence: 0.85 },
  { id: "oom-killed", pattern: /\bKilled\b.*\b(OOM|signal)\b|\b(signal|Process).*\bKilled\b/i, category: "oom", confidence: 0.8 },

  // Network
  { id: "network-etimedout", pattern: /ETIMEDOUT/i, category: "network", confidence: 0.9 },
  // Lowered from 0.9: ECONNREFUSED on localhost/127.0.0.1 is often a local service
  // not starting (environment issue), not a network infra failure. Let the LLM decide.
  { id: "network-econnrefused", pattern: /ECONNREFUSED/i, category: "network", confidence: 0.7 },
  { id: "network-econnreset", pattern: /ECONNRESET/i, category: "network", confidence: 0.9 },
  { id: "dns-resolve-host", pattern: /Could not resolve host/i, category: "dns", confidence: 0.95 },
  { id: "dns-no-such-host", pattern: /no such host/i, category: "dns", confidence: 0.9 },
  { id: "dns-name-not-known", pattern: /Name or service not known/i, category: "dns", confidence: 0.9 },
  { id: "dns-enotfound", pattern: /getaddrinfo.*ENOTFOUND/i, category: "dns", confidence: 0.9 },

  // Package registries / CDN outages
  { id: "registry-503", pattern: /503 Service\s+(Temporarily\s+)?Unavailable/i, category: "registry-outage", confidence: 0.85 },
  { id: "registry-502", pattern: /502 Bad Gateway/i, category: "registry-outage", confidence: 0.85 },
  { id: "registry-5xx", pattern: /returned error:\s*50[234]/i, category: "registry-outage", confidence: 0.85 },
  { id: "registry-transfer", pattern: /Could not transfer artifact/i, category: "registry-outage", confidence: 0.8 },

  // Cloud provider
  { id: "cloud-request-limit", pattern: /RequestLimitExceeded/i, category: "cloud-throttle", confidence: 0.9 },
  { id: "cloud-throttle", pattern: /ThrottlingException/i, category: "cloud-throttle", confidence: 0.9 },
  { id: "cloud-internal", pattern: /InternalError.*Service/i, category: "cloud-outage", confidence: 0.8 },

  // GitHub runner
  { id: "runner-shutdown", pattern: /runner has received a shutdown signal/i, category: "runner-preemption", confidence: 0.95 },
  { id: "runner-error", pattern: /hosted runner encountered an error/i, category: "runner-error", confidence: 0.95 },

  // Timeouts
  { id: "timeout-waiting", pattern: /timed?\s*out.*waiting/i, category: "timeout", confidence: 0.85 },
  { id: "timeout-operation", pattern: /operation timed?\s*out/i, category: "timeout", confidence: 0.85 },
];

// SOFT SIGNALS are NOT in code. They're in the agent brain as worked examples.
// The LLM recognizes "requires go >= 1.26.0" or "DLL load failed" from context,
// not regex. Adding more regex patterns is overfitting — teach the LLM instead.
//
// See .claude/agents/ci-culprit-scout.md "Soft Signal Examples" section for:
// - Version constraints (Go, Node, Rust, Python)
// - Dependency resolution failures
// - DLL/shared library load errors
// - Platform compatibility issues
// - Build/wheel failures

export const INFRA_PATTERNS: InfraPattern[] = CORE_INFRA_PATTERNS;

const CONTAINER_CONTEXT_PATTERN =
  /\b(?:docker|container|ghcr\.io|gcr\.io|ecr\.aws|quay\.io|docker\.io|oci)\b/i;

const PACKAGE_REGISTRY_CONTEXT_PATTERN =
  /\b(?:registry\.npmjs\.org|pypi\.org|rubygems\.org|repo\.maven\.apache\.org|api\.nuget\.org|crates\.io|packages\.github\.com|artifactory|jfrog|ghcr\.io|gcr\.io|ecr\.aws|docker\.io)\b/i;

const LOOPBACK_ADDRESS_PATTERN =
  /\b(?:localhost|127\.0\.0\.1|0\.0\.0\.0|::1)\b/i;

function hasContainerContext(errorText: string): boolean {
  return CONTAINER_CONTEXT_PATTERN.test(errorText);
}

function hasPackageRegistryContext(errorText: string): boolean {
  return PACKAGE_REGISTRY_CONTEXT_PATTERN.test(errorText);
}

function isLoopbackConnection(errorText: string): boolean {
  return LOOPBACK_ADDRESS_PATTERN.test(errorText);
}

export function classifyInfra(errorText: string): InfraResult | null {
  for (const { id, pattern, category, confidence } of INFRA_PATTERNS) {
    const match = errorText.match(pattern);
    if (match) {
      if (category === "docker-pull" && pattern.source.includes("manifest unknown")) {
        // Only treat "manifest unknown" as a Docker pull failure when there is
        // container/image context; bare package manifest errors should stay unmatched.
        if (!hasContainerContext(errorText) && !/failed to pull image/i.test(errorText)) {
          continue;
        }
      }

      if (category === "registry-outage") {
        const isBroadHttp5xxPattern =
          pattern.source.includes("503 Service") ||
          pattern.source.includes("502 Bad Gateway") ||
          pattern.source.includes("returned error:");

        // Bare 5xxs are too ambiguous; require package-registry context before matching.
        if (isBroadHttp5xxPattern && !hasPackageRegistryContext(errorText)) {
          continue;
        }
      }

      return {
        category,
        confidence:
          pattern.source.includes("ECONNREFUSED") && isLoopbackConnection(errorText)
            ? 0.6
            : confidence,
        matchedPattern: match[0],
        patternId: id,
      };
    }
  }
  return null;
}
