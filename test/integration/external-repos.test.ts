import { describe, it, expect } from "bun:test";
import { extractLogStructure } from "../../src/extractors/log-structure";
import { extractInfraSignals } from "../../src/extractors/infra-signals";

const pydanticLog = await Bun.file("test/fixtures/external/pydantic-deps-check.txt").text();
const fastapiLabelsLog = await Bun.file("test/fixtures/external/fastapi-labels.txt").text();
const fastapiPrecommitLog = await Bun.file("test/fixtures/external/fastapi-precommit.txt").text();

describe("External repo fixtures — generality test", () => {
  describe("pydantic/pydantic — missing test dependency", () => {
    it("extracts step structure from a real pydantic CI log", () => {
      const structure = extractLogStructure(pydanticLog);
      expect(structure.steps.length).toBeGreaterThan(0);
      expect(structure.rawLineCount).toBeGreaterThan(100);
    });

    it("detects the failed step", () => {
      const structure = extractLogStructure(pydanticLog);
      expect(structure.failedSteps.length).toBeGreaterThan(0);
    });

    it("errors include the ModuleNotFoundError", () => {
      const structure = extractLogStructure(pydanticLog);
      const errorMessages = structure.errors.map(e => e.message);
      expect(errorMessages.some(m => m.includes("ModuleNotFoundError") || m.includes("hypothesis"))).toBeTrue();
    });

    it("infra signals correctly leave this as unmatched (LLM must reason)", () => {
      const structure = extractLogStructure(pydanticLog);
      const errors = structure.errors.map(e => e.message);
      const signals = extractInfraSignals(errors);
      // ModuleNotFoundError is NOT infra — it's an environment issue
      // The LLM should classify this, not a pattern
      expect(signals.unmatched.length).toBeGreaterThan(0);
    });
  });

  describe("fastapi/fastapi — missing PR label", () => {
    it("extracts structure from short log", () => {
      const structure = extractLogStructure(fastapiLabelsLog);
      expect(structure.rawLineCount).toBeGreaterThan(10);
    });

    it("captures the label check error", () => {
      const structure = extractLogStructure(fastapiLabelsLog);
      const allText = [
        ...structure.errors.map(e => e.message),
        ...structure.failedSteps.map(s => s.output),
        ...structure.steps.map(s => s.output),
      ].join("\n");
      expect(allText.toLowerCase()).toContain("label");
    });
  });

  describe("fastapi/fastapi — pre-commit formatter", () => {
    it("extracts step structure from long pre-commit log", () => {
      const structure = extractLogStructure(fastapiPrecommitLog);
      expect(structure.steps.length).toBeGreaterThan(5);
      expect(structure.rawLineCount).toBeGreaterThan(1000);
    });

    it("detects failed steps", () => {
      const structure = extractLogStructure(fastapiPrecommitLog);
      expect(structure.failedSteps.length).toBeGreaterThan(0);
    });

    it("failed step output contains the diff (the actual problem)", () => {
      const structure = extractLogStructure(fastapiPrecommitLog);
      const outputs = structure.failedSteps.map(s => s.output).join("\n");
      // The pre-commit shows a diff — this is the key data the LLM needs
      expect(outputs).toContain("test_ambiguous_params");
    });
  });
});
