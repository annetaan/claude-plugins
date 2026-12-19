import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  type DepsRecord,
  fingerprintOf,
  parseRecord,
  renderRecord,
} from "../plugins/annetaan/scripts/pure/deps-record.ts";

const full: DepsRecord = {
  fingerprint: "a".repeat(64),
  files: [
    { path: "plugins/annetaan/skills/ex-deps/", kind: "append" },
    { path: "README.md", kind: "section", section: "The record" },
    { path: "README.md", kind: "section", section: "wide" },
    { path: "plugins/annetaan/scripts/project.ts", kind: "wide" },
  ],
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

test("a file is written with its scope, a section's whitespace squeezed", () => {
  const text = renderRecord({
    ...full,
    files: [
      { path: "src/", kind: "append" },
      { path: "a.md", kind: "section", section: "  What\t is   ordered " },
      { path: "b.ts", kind: "wide" },
    ],
  });
  const lines = ["- `src/`: append", "- `a.md`: section What is ordered", "- `b.ts`: wide"];
  assert.ok(text.includes(`Files it changes:\n${lines.join("\n")}\n\n`), text);
  assert.deepEqual(parseRecord(text)?.files[1], {
    path: "a.md",
    kind: "section",
    section: "What is ordered",
  });
});

test("a file line with no scope reads as wide, and the record keeps the edges ex-deps drew", () => {
  const text = renderRecord({ ...full, files: [{ path: "src/a.ts", kind: "wide" }] });
  assert.deepEqual(parseRecord(text.replace("- `src/a.ts`: wide", "- `src/a.ts`")), {
    ...full,
    files: [{ path: "src/a.ts", kind: "wide" }],
  });
});

test("a fingerprint differs from the one of the same text without the version", () => {
  const issue = { title: "T", body: "B", subIssues: [{ number: 3, title: "S", body: null }] };
  const sha = (value: unknown): string =>
    createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const hashed = ["T", "B", [["#3", "S", ""]]];
  assert.notEqual(fingerprintOf(issue), sha(hashed));
  assert.equal(fingerprintOf(issue), sha([2, ...hashed]));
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
    text.replace(": append", ": added"),
    text.replace(": section The record", ": section "),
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
