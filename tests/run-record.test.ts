import { test } from "node:test";
import assert from "node:assert/strict";
import { scopeState } from "../plugins/annetaan/scripts/pure/review-file.ts";
import { parseRecord, type RunRecord } from "../plugins/annetaan/scripts/pure/run-record.ts";

const RECORD: RunRecord = {
  start: "83ff391085338ee35a020c935cba23a2e57a17f8",
  entry: "issue",
  base: "main",
  head: null,
  level: "high",
  source: "file",
  issue: 5,
  pr: null,
  mode: "normal",
  decisions: "issue",
  designSession: null,
  phases: [],
};

const parsed = (changed: Readonly<Record<string, unknown>>): RunRecord | null =>
  parseRecord(JSON.stringify({ ...RECORD, ...changed }));

test("parseRecord reads back a record of every level and source", () => {
  for (const level of ["standard", "high"]) {
    for (const source of ["file", "override", "default"]) {
      assert.deepEqual(parsed({ level, source }), { ...RECORD, level, source });
    }
  }
});

test("parseRecord returns null for a level or a source begin does not write", () => {
  assert.equal(parsed({ level: "low" }), null);
  assert.equal(parsed({ source: "guess" }), null);
  assert.equal(parsed({ level: 2 }), null);
  assert.equal(parsed({ source: null }), null);
});

test("the types refuse a level and a scope outside the closed words", () => {
  // @ts-expect-error a level is standard or high
  const low: RunRecord = { ...RECORD, level: "low" };
  assert.equal(parseRecord(JSON.stringify(low)), null);
  // @ts-expect-error a scope is task-<k> or merge
  assert.equal(scopeState({}, "work").round, 1);
});
