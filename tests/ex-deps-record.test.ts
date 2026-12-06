import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type DepsRecord,
  fingerprintOf,
  parseRecord,
  renderRecord,
} from "../plugins/annetaan/skills/ex-deps/scripts/pure/record.ts";

const full: DepsRecord = {
  fingerprint: "a".repeat(64),
  files: ["plugins/annetaan/skills/ex-deps/", "plugins/annetaan/scripts/project.ts"],
  needs: [{ number: 448, why: "it reads the setting #448 adds" }],
  owned: [448, 452],
  keptOff: [460],
};

test("render and parse give back the same record", () => {
  const text = renderRecord(full);
  assert.ok(text.startsWith("**[ex-deps]** Dependencies\n\nJudged: "), text);
  assert.deepEqual(parseRecord(text), full);
  assert.deepEqual(parseRecord(text.replaceAll("\n", "\r\n")), full);
});

test("an empty list is written - none", () => {
  const empty: DepsRecord = { ...full, files: [], needs: [], owned: [], keptOff: [] };
  const text = renderRecord(empty);
  assert.equal(text.split("\n").filter((line) => line === "- none").length, 4, text);
  assert.deepEqual(parseRecord(text), empty);
});

test("a need with an empty why reads back as a record", () => {
  const record: DepsRecord = { ...full, needs: [{ number: 448, why: "" }] };
  assert.deepEqual(parseRecord(renderRecord(record)), record);
});

test("a comment that does not parse reads as no record", () => {
  const text = renderRecord(full);
  for (const broken of [
    "",
    "A person's comment.",
    text.replace("Judged: ", "Judged: x"),
    text.replace("Needs first:", "Needs:"),
    text.replace("- #448: it reads", "- 448: it reads"),
    text.replace("Kept off by a person:\n- #460\n", ""),
    `${text}\nMore text.\n`,
  ]) {
    assert.equal(parseRecord(broken), null, broken);
  }
});

test("a parent's fingerprint changes when an open sub-issue's body changes", () => {
  const parent = {
    title: "Project",
    body: "From: `main`\r\n\r\n## Goal\r\n",
    subIssues: [
      { number: 12, title: "B", body: "two" },
      { number: 11, title: "A", body: "one" },
    ],
  };
  const before = fingerprintOf(parent);
  assert.match(before, /^[0-9a-f]{64}$/u);
  assert.equal(fingerprintOf({ ...parent, subIssues: parent.subIssues.toReversed() }), before);
  assert.equal(fingerprintOf({ ...parent, body: "From: `main`\n\n## Goal\n" }), before);
  assert.notEqual(
    fingerprintOf({
      ...parent,
      subIssues: [
        { number: 12, title: "B", body: "two" },
        { number: 11, title: "A", body: "one, changed" },
      ],
    }),
    before,
  );
  assert.notEqual(fingerprintOf({ ...parent, subIssues: [] }), before);
});
