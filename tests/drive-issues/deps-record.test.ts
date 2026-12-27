import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  type DepsRecord,
  fileListFromComment,
  parseRecord,
  renderRecord,
} from "../../plugins/drive-issues/scripts/pure/deps-record.ts";
import {
  fingerprintOf,
  issueTextLine,
  readFileList,
} from "../../plugins/drive-issues/scripts/pure/file-list.ts";

const full: DepsRecord = {
  fingerprint: "a".repeat(64),
  files: [
    { path: "plugins/drive-issues/skills/deps/", kind: "append" },
    { path: "README.md", kind: "section", section: "The record" },
    { path: "README.md", kind: "section", section: "wide" },
    { path: "plugins/annetaan/scripts/issue.ts", kind: "unknown" },
    { path: "plugins/annetaan/scripts/planned-issue.ts", kind: "wide" },
  ],
  needs: [{ number: 448, why: "it reads the setting #448 adds" }],
  owned: [448, 452],
  keptOff: [460],
};

test("render and parse give back the same record", () => {
  const text = renderRecord(full);
  assert.ok(text.startsWith("**[deps]** Dependencies\n\nJudged: "), text);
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

test("a file line with no scope reads as an unknown part and is written back the same", () => {
  const wide = renderRecord({ ...full, files: [{ path: "src/a.ts", kind: "wide" }] });
  const text = wide.replace("- `src/a.ts`: wide", "- `src/a.ts`");
  const record: DepsRecord = { ...full, files: [{ path: "src/a.ts", kind: "unknown" }] };
  assert.notEqual(text, wide);
  assert.deepEqual(parseRecord(text), record);
  assert.equal(renderRecord(record), text);
});

test("a fingerprint differs from the one of the same text without the version", () => {
  const issue = { title: "T", body: "B" };
  const sha = (value: unknown): string =>
    createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const hashed = ["T", "B"];
  assert.notEqual(fingerprintOf(issue), sha(hashed));
  assert.equal(fingerprintOf(issue), sha([3, ...hashed]));
});

test("a fingerprint is of the JSON in UTF-8 with only quotes, backslashes and control characters escaped", () => {
  const issue = { title: "キューを足す", body: '## 目的\r\n\r\n動く 🎉 "a" <b> & /x\\y\t.\r\n' };
  const json = '[3,"キューを足す","## 目的\\n\\n動く 🎉 \\"a\\" <b> & /x\\\\y\\t.\\n"]';
  assert.equal(fingerprintOf(issue), createHash("sha256").update(json, "utf8").digest("hex"));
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
    text.replace(": append", ": unknown"),
    text.replace(": section The record", ": section "),
    text.replace("- #448: it reads", "- 448: it reads"),
    text.replace("Kept off by a person:\n- #460\n", ""),
    `${text}\nMore text.\n`,
  ]) {
    assert.equal(parseRecord(broken), null, broken);
  }
});

test("a fingerprint comes from the title and the body alone, with CRLF read as LF", () => {
  const issue = { title: "Planned", body: "## Goal\r\n" };
  const before = fingerprintOf(issue);
  assert.match(before, /^[0-9a-f]{64}$/u);
  const more = { ...issue, labels: ["planned"], updatedAt: "2026-01-01T00:00:00Z" };
  assert.equal(fingerprintOf(more), before);
  assert.equal(fingerprintOf({ ...issue, body: "## Goal\n" }), before);
  assert.notEqual(fingerprintOf({ ...issue, title: "Other" }), before);
  assert.notEqual(fingerprintOf({ ...issue, body: "## Goal\n\nMore.\n" }), before);
});

const FINGERPRINT = "a".repeat(64);

const GOOD = ["- `src/a.ts`: append", "- `src/a.ts`: section One of", "", "- `src/`: wide"];

const listing = (
  files: readonly string[] = GOOD,
  marker = "**[plan-x]** Touches",
  text = issueTextLine(FINGERPRINT),
): string =>
  [
    marker,
    "",
    text,
    "",
    "# Any title",
    "",
    "## Files",
    "",
    ...files,
    "",
    "## More",
    "",
    "x",
    "",
  ].join("\n");

test("fileListFromComment reads a comment with any marker and gives null for another text or a malformed line", () => {
  const read = ["**[plan-x]** Touches", "**[workflow]** Design", "I will change these."].map(
    (marker) => listing(GOOD, marker),
  );
  for (const text of [...read, listing().replaceAll("\n", "\r\n")]) {
    assert.deepEqual(fileListFromComment(text, FINGERPRINT), [
      { path: "src/a.ts", kind: "append" },
      { path: "src/a.ts", kind: "section", section: "One of" },
      { path: "src/", kind: "wide" },
    ]);
  }
  const line = issueTextLine(FINGERPRINT);
  const cases: readonly (readonly [string, string])[] = [
    ["another fingerprint", listing(GOOD, "x", issueTextLine("b".repeat(64)))],
    ["no Issue text: line", listing(GOOD, "x", "")],
    ["an Issue text: line on line 1", listing(GOOD, line, "")],
    ["an Issue text: line on line 5", listing(GOOD, "x\n", line)],
    ["no Files", `x\n\n${line}\n\n# Any title\n`],
    ["an empty Files", listing([])],
    ["no scope", listing([...GOOD, "- `src/b.ts`"])],
    ["prose", listing([...GOOD, "2 files"])],
    ["empty", ""],
  ];
  for (const [name, text] of cases) {
    assert.equal(fileListFromComment(text, FINGERPRINT), null, name);
  }
});

test("readFileList reads the last Files heading outside a code fence, up to the next heading, and lists the lines that are no scoped touch", () => {
  const text = [
    "## Files",
    "",
    "- `old.ts`: wide",
    "",
    "## Files",
    "",
    "- `new.ts`: wide",
    "- `new.ts`: section  ",
    "- new.ts: wide",
    "- `new.ts`: unknown",
    "",
    "# Afterwards",
    "",
    "```markdown",
    "## Files",
    "",
    "- `fenced.ts`: wide",
    "```",
    "",
  ].join("\n");
  assert.deepEqual(readFileList(text), {
    files: [{ path: "new.ts", kind: "wide" }],
    malformed: ["- `new.ts`: section  ", "- new.ts: wide", "- `new.ts`: unknown"],
  });
  assert.deepEqual(readFileList("# Design\n").malformed, ["## Files"]);
});
