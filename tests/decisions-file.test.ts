import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DECISIONS_SECTIONS_FIX,
  byModelAnswers,
  decisionBody,
  decisionEntries,
  filedIssue,
  filedNames,
  withDecisionSection,
} from "../plugins/annetaan/scripts/pure/decisions-file.ts";
import type { LintReason } from "../plugins/annetaan/scripts/pure/review-file.ts";

const codes = (reasons: readonly LintReason[]): readonly string[] =>
  reasons.map(({ code }) => code);

const text = [
  "# Decisions",
  "",
  "## セッションを Redis に置く",
  "",
  "Area: infrastructure",
  "",
  "### What was decided",
  "",
  "セッションは共有の Redis に移す。",
  "",
  "### Other options and why this one",
  "",
  "スティッキーセッションではデプロイのたびに全員がログアウトする。",
  "",
  "### Where it landed",
  "",
  "- `src/session/store.ts`",
  "",
  "### To overturn it",
  "",
  "```text",
  "/annetaan:workflow セッションをプロセスのメモリに戻す。",
  "```",
  "",
].join("\n");

test("decisionEntries reads an entry written in Japanese with no reason", () => {
  const { reasons, entries } = decisionEntries(text, 0);
  assert.deepEqual(reasons, []);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.title, "セッションを Redis に置く");
  assert.equal(entries[0]?.area, "infrastructure");
  assert.deepEqual(entries[0]?.parts["What was decided"], ["セッションは共有の Redis に移す。"]);
});

test("decisionEntries gives area and landed on a Japanese area and an unquoted path", () => {
  const broken = text
    .split("Area: infrastructure")
    .join("Area: インフラ")
    .split("- `src/session/store.ts`")
    .join("- src/session/store.ts");
  assert.deepEqual(codes(decisionEntries(broken, 0).reasons), ["area", "landed"]);
});

test("decisionEntries takes None. alone, and refuses an empty file", () => {
  assert.deepEqual(decisionEntries("# Decisions\n\nNone.\n", 0), { reasons: [], entries: [] });
  assert.deepEqual(decisionEntries("# Decisions\n", 0).reasons, [
    { code: "sections", fix: DECISIONS_SECTIONS_FIX },
  ]);
});

test("decisionBody writes the area and the pull request into the issue body", () => {
  const [entry] = decisionEntries(text, 0).entries;
  assert.ok(entry !== undefined);
  assert.equal(
    decisionBody(entry, 42),
    [
      "## What was decided",
      "",
      "Area: infrastructure",
      "",
      "セッションは共有の Redis に移す。",
      "",
      "## Other options and why this one",
      "",
      "スティッキーセッションではデプロイのたびに全員がログアウトする。",
      "",
      "## Where it landed",
      "",
      "Pull request: #42",
      "",
      "- `src/session/store.ts`",
      "",
      "## To overturn it",
      "",
      "```text",
      "/annetaan:workflow セッションをプロセスのメモリに戻す。",
      "```",
      "",
    ].join("\n"),
  );
  const filed = filedIssue(entry, "https://github.com/o/r/issues/7\n");
  assert.deepEqual(filed, {
    title: "セッションを Redis に置く",
    number: 7,
    url: "https://github.com/o/r/issues/7",
  });
  assert.equal(filedNames([filed]), "#7 セッションを Redis に置く");
  assert.equal(filedNames([]), "none");
});

const question = text.split("Area: infrastructure").join("Area: question");

test("lint: Area: question passes", () => {
  const { reasons, entries } = decisionEntries(question, 1);
  assert.deepEqual(reasons, []);
  assert.equal(entries[0]?.area, "question");
});

test("lint: a count of Area: question entries other than the by-model answers gives questions", () => {
  assert.deepEqual(codes(decisionEntries(question, 0).reasons), ["questions"]);
  assert.deepEqual(codes(decisionEntries(question, 2).reasons), ["questions"]);
  assert.deepEqual(codes(decisionEntries(text, 1).reasons), ["questions"]);
  assert.deepEqual(codes(decisionEntries("# Decisions\n\nNone.\n", 1).reasons), ["questions"]);
});

test("byModelAnswers counts the lines that start with Answered: and end with (by model)", () => {
  const design = [
    "### Q1. One",
    "",
    "Answered: Keep it (by model)",
    "",
    "### Q2. Two",
    "",
    "Answered: Drop it (recommended)",
    "",
    "Cannot be taken back: the data it deletes",
    "",
    "  Answered: Indented (by model)",
    "Answered: Another (recommended) (by model)",
  ].join("\n");
  assert.equal(byModelAnswers(design), 2);
  assert.equal(byModelAnswers(""), 0);
});

const issues = [
  { title: "Keep it", number: 7, url: "https://github.com/o/r/issues/7" },
  { title: "Store sessions in Redis", number: 8, url: "https://github.com/o/r/issues/8" },
];

test("withDecisionSection puts the section after the head lines and rewrites it in place", () => {
  const body = "Closes #5\n\n## Summary\n\nWhat changed.\n\nLevel: standard (file)\n";
  const once = withDecisionSection(body, issues);
  assert.equal(
    once,
    "Closes #5\n\n## Decision issues\n\n- #7 Keep it\n- #8 Store sessions in Redis\n\n## Summary\n\nWhat changed.\n\nLevel: standard (file)\n",
  );
  assert.equal(withDecisionSection(once, issues), once);
  assert.equal(
    withDecisionSection(once, issues.slice(0, 1)),
    "Closes #5\n\n## Decision issues\n\n- #7 Keep it\n\n## Summary\n\nWhat changed.\n\nLevel: standard (file)\n",
  );
  const project = "Implements #12\nPart of #88\n\nProse first.\n";
  const linked = withDecisionSection(project, issues.slice(0, 1));
  assert.equal(
    linked,
    "Implements #12\nPart of #88\n\n## Decision issues\n\n- #7 Keep it\n\nProse first.\n",
  );
  assert.equal(withDecisionSection(linked, issues.slice(0, 1)), linked);
  assert.equal(
    withDecisionSection("No head.\n", issues.slice(0, 1)),
    "## Decision issues\n\n- #7 Keep it\n\nNo head.\n",
  );
  assert.equal(withDecisionSection(body, []), body);
});

test("withDecisionSection keeps a report that opens with a list on a second run", () => {
  const body = "Closes #5\n\n- Adds a flag\n- Moves a module\n\nLevel: standard (file)\n";
  const once = withDecisionSection(body, issues.slice(0, 1));
  assert.equal(
    once,
    "Closes #5\n\n## Decision issues\n\n- #7 Keep it\n\n- Adds a flag\n- Moves a module\n\nLevel: standard (file)\n",
  );
  assert.equal(withDecisionSection(once, issues.slice(0, 1)), once);
  assert.equal(withDecisionSection(once, []), body);
});
