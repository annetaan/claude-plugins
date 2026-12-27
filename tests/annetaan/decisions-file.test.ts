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
  withRunDecisions,
} from "../../plugins/annetaan/scripts/pure/decisions-file.ts";
import { pullRequestOf } from "../../plugins/annetaan/skills/explain-decision/scripts/pure/explanation.ts";
import type { LintReason } from "../../plugins/annetaan/scripts/pure/review-file.ts";

const NO_FIGURES: ReadonlyMap<string, number> = new Map();

const codes = (reasons: readonly LintReason[]): readonly string[] =>
  reasons.map(({ code }) => code);

const text = [
  "# Decisions",
  "",
  "## セッション：Redis に置く",
  "",
  "Area: infrastructure",
  "",
  "### Background",
  "",
  "いまはデプロイのたびに全員がログアウトする。",
  "",
  "### Place and size",
  "",
  "セッションの保存先だけが変わる。",
  "",
  "### What was decided",
  "",
  "セッションは共有の Redis に移す。",
  "",
  "### Options compared",
  "",
  "| 案 | リスク |",
  "| --- | --- |",
  "| Redis | Redis の停止 |",
  "",
  "### If it stays or is overturned",
  "",
  "戻すと、またログアウトが起きる。",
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
  const { reasons, entries } = decisionEntries(text, 0, NO_FIGURES);
  assert.deepEqual(reasons, []);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.title, "セッション：Redis に置く");
  assert.equal(entries[0]?.area, "infrastructure");
  assert.deepEqual(entries[0]?.parts["What was decided"], ["セッションは共有の Redis に移す。"]);
});

test("decisionEntries gives area and landed on a Japanese area and an unquoted path", () => {
  const broken = text
    .split("Area: infrastructure")
    .join("Area: インフラ")
    .split("- `src/session/store.ts`")
    .join("- src/session/store.ts");
  assert.deepEqual(codes(decisionEntries(broken, 0, NO_FIGURES).reasons), ["area", "landed"]);
});

test("decisionEntries takes None. alone, and refuses an empty file", () => {
  assert.deepEqual(decisionEntries("# Decisions\n\nNone.\n", 0, NO_FIGURES), {
    reasons: [],
    entries: [],
  });
  assert.deepEqual(decisionEntries("# Decisions\n", 0, NO_FIGURES).reasons, [
    { code: "sections", fix: DECISIONS_SECTIONS_FIX },
  ]);
});

test("decisionEntries takes a scope before a half-width or a full-width colon, and gives title without one", () => {
  const titled = (title: string): readonly string[] =>
    codes(decisionEntries(text.replace("セッション：Redis に置く", title), 0, NO_FIGURES).reasons);
  for (const title of [
    "セッション：Redis に置く",
    "セッション: Redis に置く",
    "settings skill: clear the worktree",
    "`/annetaan:settings`: clear the worktree",
  ]) {
    assert.deepEqual(titled(title), [], title);
  }
  for (const title of [
    "セッションを Redis に置く",
    "：Redis に置く",
    "セッション：",
    "`/annetaan:settings` removes its worktree once its pull request is open",
  ]) {
    assert.deepEqual(titled(title), ["title"], title);
  }
});

test("pullRequestOf reads the pull request from the body decisionBody writes", () => {
  const [entry] = decisionEntries(text, 0, NO_FIGURES).entries;
  assert.ok(entry !== undefined);
  assert.equal(pullRequestOf(decisionBody(entry, 42)), 42);
});

test("decisionBody opens with the background, and writes the area under Place and size and the pull request under Where it landed", () => {
  const [entry] = decisionEntries(text, 0, NO_FIGURES).entries;
  assert.ok(entry !== undefined);
  assert.equal(
    decisionBody(entry, 42),
    [
      "## Background",
      "",
      "いまはデプロイのたびに全員がログアウトする。",
      "",
      "## Place and size",
      "",
      "Area: infrastructure",
      "",
      "セッションの保存先だけが変わる。",
      "",
      "## What was decided",
      "",
      "セッションは共有の Redis に移す。",
      "",
      "## Options compared",
      "",
      "| 案 | リスク |",
      "| --- | --- |",
      "| Redis | Redis の停止 |",
      "",
      "## If it stays or is overturned",
      "",
      "戻すと、またログアウトが起きる。",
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
  const filed = filedIssue(entry, "https://github.com/o/r/issues/7\n", []);
  assert.deepEqual(filed, {
    title: "セッション：Redis に置く",
    number: 7,
    url: "https://github.com/o/r/issues/7",
    missing: [],
  });
  assert.equal(filedNames([filed]), "#7 セッション：Redis に置く");
  assert.equal(filedNames([]), "none");
});

const question = text.split("Area: infrastructure").join("Area: question");

test("lint: Area: question passes", () => {
  const { reasons, entries } = decisionEntries(question, 1, NO_FIGURES);
  assert.deepEqual(reasons, []);
  assert.equal(entries[0]?.area, "question");
});

test("lint: a count of Area: question entries other than the by-model answers gives questions", () => {
  assert.deepEqual(codes(decisionEntries(question, 0, NO_FIGURES).reasons), ["questions"]);
  assert.deepEqual(codes(decisionEntries(question, 2, NO_FIGURES).reasons), ["questions"]);
  assert.deepEqual(codes(decisionEntries(text, 1, NO_FIGURES).reasons), ["questions"]);
  assert.deepEqual(codes(decisionEntries("# Decisions\n\nNone.\n", 1, NO_FIGURES).reasons), [
    "questions",
  ]);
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
  { title: "Keep it", number: 7, url: "https://github.com/o/r/issues/7", missing: [] },
  {
    title: "Store sessions in Redis",
    number: 8,
    url: "https://github.com/o/r/issues/8",
    missing: [],
  },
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
  "## Retries: keep the count at three",
  "",
  "Area: delivery",
  "",
  "### Background",
  "",
  "A failed upload is tried again.",
  "",
  "### Place and size",
  "",
  "The upload step alone.",
  "",
  "### What was decided",
  "",
  "Three retries.",
  "",
  "### Options compared",
  "",
  "| Option | Risk |",
  "| --- | --- |",
  "| Five | a slow run |",
  "",
  "### If it stays or is overturned",
  "",
  "One number changes.",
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

const runEntries = decisionEntries(twoEntries, 0, NO_FIGURES).entries;

const runSection = [
  "## Run decisions",
  "",
  "### セッション：Redis に置く",
  "",
  "<details>",
  "<summary>Read the decision</summary>",
  "",
  "#### Background",
  "",
  "いまはデプロイのたびに全員がログアウトする。",
  "",
  "#### Place and size",
  "",
  "Area: infrastructure",
  "",
  "セッションの保存先だけが変わる。",
  "",
  "#### What was decided",
  "",
  "セッションは共有の Redis に移す。",
  "",
  "#### Options compared",
  "",
  "| 案 | リスク |",
  "| --- | --- |",
  "| Redis | Redis の停止 |",
  "",
  "#### If it stays or is overturned",
  "",
  "戻すと、またログアウトが起きる。",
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
  "</details>",
  "",
  "### Retries: keep the count at three",
  "",
  "<details>",
  "<summary>Read the decision</summary>",
  "",
  "#### Background",
  "",
  "A failed upload is tried again.",
  "",
  "#### Place and size",
  "",
  "Area: delivery",
  "",
  "The upload step alone.",
  "",
  "#### What was decided",
  "",
  "Three retries.",
  "",
  "#### Options compared",
  "",
  "| Option | Risk |",
  "| --- | --- |",
  "| Five | a slow run |",
  "",
  "#### If it stays or is overturned",
  "",
  "One number changes.",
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
  "</details>",
  "",
  "",
].join("\n");

test("withRunDecisions puts every entry folded under its title after the head lines and rewrites the section in place", () => {
  assert.deepEqual(decisionEntries(twoEntries, 0, NO_FIGURES).reasons, []);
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
    `Closes #5\n\n## Run decisions\n\n${runSection.slice(runSection.indexOf("### Retries"))}# Title\n\n## Why\n\nBecause.\n\nPhase: design a..b\nLevel: standard (file)\n`,
  );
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

test("withRunDecisions takes a ## line inside a ~~~ or ```` fence for no section and no end of one", () => {
  const quoted =
    "Closes #5\n\n# Title\n\n~~~~markdown\n## Run decisions\n\n### Quoted\n~~~~\n\nAfter the example.\n\n## Review\n\nLevel: standard (file)\n";
  const put = withRunDecisions(quoted, runEntries.slice(1));
  assert.equal(
    put,
    quoted.replace(
      "Closes #5\n\n",
      `Closes #5\n\n${runSection.slice(0, runSection.indexOf("### セッション"))}${runSection.slice(runSection.indexOf("### Retries"))}`,
    ),
  );
  assert.equal(withRunDecisions(put, runEntries.slice(1)), put);
  const inside =
    "## Run decisions\n\n### Real\n\n````text\n~~~\n## Not an end\n~~~\n````\n\n## Next\n";
  assert.equal(withRunDecisions(inside, runEntries), `${runSection}## Next\n`);
});
