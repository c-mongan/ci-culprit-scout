import { describe, it, expect } from "bun:test";
import { classifyInfra, INFRA_PATTERNS } from "../../src/classifiers/infra";

describe("Infrastructure Error Classifier", () => {
  describe("Docker errors", () => {
    it("detects Docker rate limit", () => {
      const result = classifyInfra(
        "toomanyrequests: You have reached your pull rate limit. You may increase the limit by authenticating"
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("docker-rate-limit");
      expect(result!.confidence).toBeGreaterThanOrEqual(0.9);
    });

    it("detects Docker pull failure", () => {
      const result = classifyInfra(
        "Error: failed to pull image ghcr.io/org/app:latest: manifest unknown"
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("docker-pull");
    });

    it("does NOT match bare manifest unknown without image context", () => {
      expect(classifyInfra("manifest unknown")).toBeNull();
      expect(classifyInfra("Error: manifest unknown for package @scope/library@2.0.0")).toBeNull();
    });
  });

  describe("Runner resource errors", () => {
    it("detects disk full", () => {
      const result = classifyInfra(
        "FATAL: write /tmp/build-cache: no space left on device"
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("disk-full");
    });

    it("detects OOM kill", () => {
      const result = classifyInfra("Process exited with signal: Killed (OOM)");
      expect(result).not.toBeNull();
      expect(result!.category).toBe("oom");
    });

    it("detects OOM error", () => {
      const result = classifyInfra("OOM killed process 12345");
      expect(result).not.toBeNull();
      expect(result!.category).toBe("oom");
    });

    it("detects OOM killer", () => {
      const result = classifyInfra("invoked OOM killer on node");
      expect(result).not.toBeNull();
      expect(result!.category).toBe("oom");
    });

    it("does NOT match test suites that test OOM handling", () => {
      expect(classifyInfra("Testing OOM handling in production simulator")).toBeNull();
      expect(classifyInfra("test_oom_recovery passed")).toBeNull();
      expect(classifyInfra("TestOOMKiller: verifying limits")).toBeNull();
    });

    it("does NOT match OOM check/monitoring messages", () => {
      expect(classifyInfra("OOM check skipped (memory monitoring disabled)")).toBeNull();
    });

    it("detects out of memory", () => {
      const result = classifyInfra(
        "FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory"
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("oom");
    });
  });

  describe("Network errors", () => {
    it("detects ETIMEDOUT", () => {
      const result = classifyInfra(
        "npm warn fetch retry ETIMEDOUT connect ETIMEDOUT 104.16.3.35:443"
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("network");
    });

    it("detects ECONNREFUSED with lowered confidence for LLM override", () => {
      const result = classifyInfra(
        "Error: connect ECONNREFUSED 127.0.0.1:5432"
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("network");
      // Localhost ECONNREFUSED is often environment/service startup noise, not infra.
      expect(result!.confidence).toBeLessThan(0.7);
      expect(result!.confidence).toBeGreaterThanOrEqual(0.5);
    });

    it("keeps remote ECONNREFUSED at the regular network confidence", () => {
      const result = classifyInfra(
        "Error: connect ECONNREFUSED 10.2.3.4:5432"
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("network");
      expect(result!.confidence).toBe(0.7);
    });

    it("treats loopback ECONNREFUSED as lower-confidence network noise", () => {
      const result = classifyInfra(
        "Error: connect ECONNREFUSED 127.0.0.1:5432"
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("network");
      expect(result!.confidence).toBeLessThan(0.7);
    });

    it("detects DNS failure", () => {
      const result = classifyInfra(
        "fatal: unable to access 'https://github.com/org/repo': Could not resolve host: github.com"
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("dns");
    });
  });

  describe("Package registry errors", () => {
    it("detects npm registry outage", () => {
      const result = classifyInfra(
        "npm ERR! 503 Service Temporarily Unavailable - GET https://registry.npmjs.org/react"
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("registry-outage");
    });

    it("detects PyPI outage", () => {
      const result = classifyInfra(
        "ERROR: 503 Service Unavailable from https://pypi.org/simple/requests/"
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("registry-outage");
    });
  });

  describe("Cloud provider errors", () => {
    it("detects cloud throttling", () => {
      const result = classifyInfra(
        "An error occurred (RequestLimitExceeded): Request limit exceeded."
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("cloud-throttle");
    });
  });

  describe("GitHub runner errors", () => {
    it("detects runner shutdown", () => {
      const result = classifyInfra(
        "The runner has received a shutdown signal. This can happen when the runner service is stopped, or a manually started runner is canceled."
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("runner-preemption");
    });

    it("detects runner error", () => {
      const result = classifyInfra(
        "The hosted runner encountered an error while running your job."
      );
      expect(result).not.toBeNull();
      expect(result!.category).toBe("runner-error");
    });
  });

  // Dependency resolution, platform compat, and build failures are now
  // SOFT SIGNALS handled by the LLM via worked examples in the agent brain.
  // The code only matches core infra patterns (Docker, OOM, network, DNS, runner).
  // These tests verify the code correctly returns null — the LLM classifies these.
  describe("Soft signals (handled by LLM, not code)", () => {
    it("does NOT match dependency resolution (LLM handles this)", () => {
      expect(classifyInfra("ERESOLVE unable to resolve dependency tree")).toBeNull();
      expect(classifyInfra("No matching distribution found for torch==2.1.0")).toBeNull();
      expect(classifyInfra("version solving failed")).toBeNull();
    });

    it("does NOT match version constraints (LLM handles this)", () => {
      expect(classifyInfra("go.mod requires go >= 1.26.0")).toBeNull();
      expect(classifyInfra('engine "node" is incompatible')).toBeNull();
    });

    it("does NOT match DLL/shared lib failures (LLM handles this)", () => {
      expect(classifyInfra("DLL load failed: module could not be found")).toBeNull();
      expect(classifyInfra("cannot open shared object file")).toBeNull();
    });
  });

  describe("Non-infra errors", () => {
    it("returns null for test failures", () => {
      const result = classifyInfra(
        "FAIL src/components/Button.test.tsx\n  TypeError: Cannot read properties of undefined (reading 'map')"
      );
      expect(result).toBeNull();
    });

    it("returns null for compilation errors", () => {
      const result = classifyInfra(
        "error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'."
      );
      expect(result).toBeNull();
    });

    it("returns null for lint errors", () => {
      const result = classifyInfra(
        "error  Unexpected console statement  no-console"
      );
      expect(result).toBeNull();
    });
  });

  describe("HTTP 5xx CDN/registry outages (core infra)", () => {
    it("does NOT match bare 502/503 without registry context", () => {
      expect(classifyInfra("curl: (22) The requested URL returned error: 502")).toBeNull();
      expect(classifyInfra("502 Bad Gateway")).toBeNull();
      expect(classifyInfra("The requested URL returned error: 503")).toBeNull();
    });

    it("matches 5xx errors when registry context is present", () => {
      const npmResult = classifyInfra(
        "npm ERR! 503 Service Temporarily Unavailable - GET https://registry.npmjs.org/react"
      );
      expect(npmResult).not.toBeNull();
      expect(npmResult!.category).toBe("registry-outage");

      const pypiResult = classifyInfra(
        "ERROR: 503 Service Unavailable from https://pypi.org/simple/requests/"
      );
      expect(pypiResult).not.toBeNull();
      expect(pypiResult!.category).toBe("registry-outage");
    });
  });

  describe("DNS variants (core infra)", () => {
    it("matches Go/Linux 'no such host' DNS failures", () => {
      const result = classifyInfra("dial tcp: lookup testgrid-data.k8s.io on 127.0.0.53:53: no such host");
      expect(result).not.toBeNull();
      expect(result!.category).toBe("dns");
    });

    it("matches Node.js ENOTFOUND DNS failures", () => {
      const result = classifyInfra("getaddrinfo ENOTFOUND registry.npmjs.org");
      expect(result).not.toBeNull();
      expect(result!.category).toBe("dns");
    });
  });

  describe("patterns list", () => {
    it("has 25 core infra patterns (soft signals moved to agent brain)", () => {
      expect(INFRA_PATTERNS.length).toBe(25);
    });

    it("each pattern has required fields", () => {
      for (const p of INFRA_PATTERNS) {
        expect(p.pattern).toBeInstanceOf(RegExp);
        expect(typeof p.category).toBe("string");
        expect(typeof p.confidence).toBe("number");
        expect(p.confidence).toBeGreaterThan(0);
        expect(p.confidence).toBeLessThanOrEqual(1);
      }
    });
  });
});
