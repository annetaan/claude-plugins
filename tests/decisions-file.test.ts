import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DECISIONS_SECTIONS_FIX,
  byModelAnswers,
  decisionBody,
  decisionEntries,
  filedIssue,
  filedNames,
  runDecisionTitles,
  withDecisionSection,
  withRunDecisions,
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

test("withDecisionSection leaves a ## Decision issues quoted in a ~~~ fence alone", () => {
  const body = "Closes #5\n\n# Title\n\n~~~markdown\n## Decision issues\n\n- #1 Quoted\n~~~\n";
  assert.equal(
    withDecisionSection(body, issues.slice(0, 1)),
    `Closes #5\n\n## Decision issues\n\n- #7 Keep it\n\n${body.slice("Closes #5\n\n".length)}`,
  );
  assert.equal(withDecisionSection(body, []), body);
});

const twoEntries = [
  text.trimEnd(),
  "",
  "## Keep the retry count",
  "",
  "Area: delivery",
  "",
  "### What was decided",
  "",
  "Three retries.",
  "",
  "### Other options and why this one",
  "",
  "Five made the run slow.",
  "",
  "### Where it landed",
  "",
  "- `src/retry.ts`",
  "",
  "### To overturn it",
  "",
  "```text",
  "/annetaan:workflow Retry five times.",
  "## Not a heading",
  "### Not a title",
  "```",
  "",
].join("\n");

const runEntries = decisionEntries(twoEntries, 0).entries;

const runSection = [
  "## Run decisions",
  "",
  "### セッションを Redis に置く",
  "",
  "Area: infrastructure",
  "",
  "#### What was decided",
  "",
  "セッションは共有の Redis に移す。",
  "",
  "#### Other options and why this one",
  "",
  "スティッキーセッションではデプロイのたびに全員がログアウトする。",
  "",
  "#### Where it landed",
  "",
  "- `src/session/store.ts`",
  "",
  "#### To overturn it",
  "",
  "```text",
  "/annetaan:workflow セッションをプロセスのメモリに戻す。",
  "```",
  "",
  "### Keep the retry count",
  "",
  "Area: delivery",
  "",
  "#### What was decided",
  "",
  "Three retries.",
  "",
  "#### Other options and why this one",
  "",
  "Five made the run slow.",
  "",
  "#### Where it landed",
  "",
  "- `src/retry.ts`",
  "",
  "#### To overturn it",
  "",
  "```text",
  "/annetaan:workflow Retry five times.",
  "## Not a heading",
  "### Not a title",
  "```",
  "",
  "",
].join("\n");

test("withRunDecisions puts every entry in full after the head lines and rewrites the section in place", () => {
  assert.deepEqual(decisionEntries(twoEntries, 0).reasons, []);
  const body =
    "Closes #5\n\n# Title\n\n## Why\n\nBecause.\n\nPhase: design a..b\nLevel: standard (file)\n";
  const once = withRunDecisions(body, runEntries);
  assert.equal(
    once,
    `Closes #5\n\n${runSection}# Title\n\n## Why\n\nBecause.\n\nPhase: design a..b\nLevel: standard (file)\n`,
  );
  assert.equal(withRunDecisions(once, runEntries), once);
  assert.equal(
    withRunDecisions(once, runEntries.slice(1)),
    `Closes #5\n\n## Run decisions\n\n${runSection.slice(runSection.indexOf("### Keep"))}# Title\n\n## Why\n\nBecause.\n\nPhase: design a..b\nLevel: standard (file)\n`,
  );
  const project = "Implements #12\nPart of #88\n\n## Summary\n";
  const put = withRunDecisions(project, runEntries);
  assert.equal(put, `Implements #12\nPart of #88\n\n${runSection}## Summary\n`);
  assert.equal(withRunDecisions(put, runEntries), put);
  assert.equal(withRunDecisions("## Summary\n", runEntries), `${runSection}## Summary\n`);
});

test("withRunDecisions ends the section before the next ## heading and before Phase: and Level: lines", () => {
  const section = "## Run decisions\n\n### Old\n\nOld text.\n\n";
  const fresh = withRunDecisions("END", runEntries.slice(1));
  const block = fresh.slice(0, fresh.indexOf("END"));
  for (const tail of ["## Next\n", "# Next\n", "Phase: design a..b\n", "Level: high (file)\n"]) {
    assert.equal(
      withRunDecisions(`Closes #5\n\n${section}${tail}`, runEntries.slice(1)),
      `Closes #5\n\n${block}${tail}`,
      tail,
    );
  }
  assert.equal(
    withRunDecisions(`Closes #5\n\n${section}`, runEntries.slice(1)),
    `Closes #5\n\n${block.slice(0, -1)}`,
  );
});

test("runDecisionTitles lists the ### titles of the section in order and none outside it or in a fence", () => {
  const body = `Closes #5\n\n${runSection}# Title\n\n### Outside\n\nLevel: standard (file)\n`;
  assert.deepEqual(runDecisionTitles(body), ["セッションを Redis に置く", "Keep the retry count"]);
  assert.deepEqual(runDecisionTitles("Closes #5\n\n# Title\n\n### Outside\n"), []);
  assert.deepEqual(runDecisionTitles("```\n## Run decisions\n\n### Fenced\n```\n"), []);
  assert.deepEqual(runDecisionTitles(withRunDecisions(body, runEntries.slice(1))), [
    "Keep the retry count",
  ]);
});

test("a ## Run decisions or ### line inside a ~~~ or ```` fence is no section and no title", () => {
  const quoted =
    "Closes #5\n\n# Title\n\n~~~~markdown\n## Run decisions\n\n### Quoted\n~~~~\n\nAfter the example.\n\n## Review\n\nLevel: standard (file)\n";
  assert.deepEqual(runDecisionTitles(quoted), []);
  const put = withRunDecisions(quoted, runEntries.slice(1));
  assert.equal(
    put,
    quoted.replace(
      "Closes #5\n\n",
      `Closes #5\n\n${runSection.slice(0, runSection.indexOf("### セッション"))}${runSection.slice(runSection.indexOf("### Keep"))}`,
    ),
  );
  assert.deepEqual(runDecisionTitles(put), ["Keep the retry count"]);
  assert.equal(withRunDecisions(put, runEntries.slice(1)), put);
  const inside =
    "## Run decisions\n\n### Real\n\n````text\n~~~\n### Not a title\n## Not an end\n~~~\n````\n\n## Next\n";
  assert.deepEqual(runDecisionTitles(inside), ["Real"]);
});
