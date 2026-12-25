import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AGENTS,
  LEVEL_SEATS,
  parseRecordLine,
  recordLine,
  withFallback,
} from "../../plugins/annetaan/scripts/pure/agent-table.ts";

test("recordLine and parseRecordLine round trip", () => {
  const fields = {
    level: "high",
    source: "override",
    designRunner: "agy",
    tasks: 3,
    rounds: 12,
    findings: 107,
  } as const;
  const line = recordLine(fields);
  assert.equal(line, "Level: high (override) · design agy · tasks 3 · rounds 12 · findings 107");
  assert.deepEqual(parseRecordLine(line), fields);
});

test("parseRecordLine refuses an unknown level, an unknown source and a trailing word", () => {
  const line = recordLine({
    level: "standard",
    source: "file",
    designRunner: "claude",
    tasks: 1,
    rounds: 1,
    findings: 0,
  });
  assert.notEqual(parseRecordLine(line), null);
  assert.equal(parseRecordLine(line.split("standard").join("low")), null);
  assert.equal(parseRecordLine(line.split("(file)").join("(guess)")), null);
  assert.equal(parseRecordLine(line.split("design claude").join("design codex")), null);
  assert.equal(parseRecordLine(`${line} more`), null);
  assert.equal(
    parseRecordLine(
      "Level: standard (file) · tasks 1 · task rounds 1 · integration rounds 0 · findings 0",
    ),
    null,
  );
});

test("parseRecordLine refuses the line without a design runner, and the line without tasks", () => {
  assert.equal(parseRecordLine("Level: standard (file) · rounds 1 · findings 0"), null);
  assert.equal(
    parseRecordLine("Level: standard (file) · design claude · rounds 1 · findings 0"),
    null,
  );
});

test("parseRecordLine reads design none", () => {
  assert.equal(
    parseRecordLine("Level: standard (default) · design none · tasks 1 · rounds 2 · findings 3")
      ?.designRunner,
    "none",
  );
});

test("every level seats a, and seat b runs only at high", () => {
  assert.deepEqual(LEVEL_SEATS, {
    standard: { a: ["opus", "high"] },
    high: { a: ["opus", "high"], b: ["fable", "medium"] },
  });
  assert.deepEqual(
    Object.keys(AGENTS).filter((name) => name.startsWith("workflow-reviewer")),
    [],
  );
});

test("parseRecordLine reads tasks 3 of a run of three tasks", () => {
  assert.deepEqual(
    parseRecordLine("Level: standard (file) · design claude · tasks 3 · rounds 5 · findings 2"),
    {
      level: "standard",
      source: "file",
      designRunner: "claude",
      tasks: 3,
      rounds: 5,
      findings: 2,
    },
  );
});

test("withFallback gives opus at the same effort for fable and null for any other model", () => {
  assert.deepEqual(withFallback("fable", "medium"), {
    model: "fable",
    effort: "medium",
    fallback: { model: "opus", effort: "medium" },
  });
  assert.deepEqual(withFallback("fable", "high").fallback, { model: "opus", effort: "high" });
  assert.equal(withFallback("opus", "high").fallback, null);
  assert.equal(withFallback("sonnet", "low").fallback, null);
});
