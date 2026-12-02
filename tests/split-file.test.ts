import { test } from "node:test";
import assert from "node:assert/strict";
import { splitLint, splitParent } from "../plugins/annetaan/scripts/pure/split-file.ts";
import { codesOf } from "./lint-codes.ts";

const decision = (n: number, box: string, other = " "): string =>
  `### D${n}. Which name?\n\nIt changes the export.\n\nOnly you know: the name the callers use.\n\n- [${box}] \`bar\` (recommended)\n  - the export is \`bar\`\n- [${other}] \`baz\`\n  - the export is \`baz\`\n`;

const TASK =
  "### T1. Rename foo\n\nAfter: none\nJudged alone: the rename on its own.\n\nRename foo to bar.\n";

const NO_TASKS = "None.\n\nThe rename turns on which name the callers use.";

const FENCED_TEXT =
  "## Goal\n\nRename foo.\n\n## Design\n\n```markdown\n## Example\n```\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nNothing.";

const fenced = (text: string): string => `\`\`\`\`markdown\n${text}\n\`\`\`\``;

type Parts = {
  readonly tasks: string;
  readonly parent: string;
  readonly edges: string;
  readonly roadmap: string;
  readonly decisions: string;
};

const GOOD: Parts = {
  tasks: TASK,
  parent: "unchanged",
  edges: "None.",
  roadmap: "Roadmap",
  decisions: "None.",
};

const split = (parts: Partial<Parts> = {}): string => {
  const p = { ...GOOD, ...parts };
  return `## Tasks\n\n${p.tasks}\n\n## Parent\n\n${p.parent}\n\n## Edges\n\n${p.edges}\n\n## ${p.roadmap}\n\nNo roadmap task: the parent names no roadmap entry.\n\n## Decisions\n\n${p.decisions}\n`;
};

const passes = (outcome: string) => ({ ok: true, reasons: [], outcome });

test("a split with tasks passes the lint with outcome tasks", () => {
  assert.deepEqual(splitLint(split()), passes("tasks"));
  assert.deepEqual(
    splitLint(
      split({
        tasks: `${TASK}\n### T2. Use bar\n\nAfter: T1\nJudged alone: the callers.\n`,
        parent: fenced(FENCED_TEXT),
        edges: "- remove #9: it no longer waits",
      }),
    ),
    passes("tasks"),
  );
});

test("a split with decisions and no tasks passes the lint with outcome decide", () => {
  assert.deepEqual(
    splitLint(split({ tasks: NO_TASKS, decisions: decision(3, " ") })),
    passes("decide"),
  );
  assert.deepEqual(
    splitLint(
      split({
        tasks: NO_TASKS,
        parent: fenced(FENCED_TEXT),
        edges: "- remove #9: it no longer waits",
        decisions: `${decision(3, " ")}\n${decision(4, " ")}`,
      }),
    ),
    passes("decide"),
  );
});

test("a split with an add line alone passes the lint with outcome wait", () => {
  assert.deepEqual(
    splitLint(
      split({
        tasks: "None. #1 can be split once #9 is merged.",
        edges: "- add #9: the rename needs its export",
      }),
    ),
    passes("wait"),
  );
  assert.deepEqual(
    splitLint(
      split({
        tasks: NO_TASKS,
        edges: "- remove #8: it is closed\n- add #9: the rename needs its export",
      }),
    ),
    passes("wait"),
  );
});

test("a split with no tasks, edges or decisions passes the lint with outcome no", () => {
  assert.deepEqual(splitLint(split({ tasks: "None. The code already does this." })), passes("no"));
});

test("a fenced parent holding a three-backtick block with a ## line passes the lint", () => {
  assert.deepEqual(splitLint(split({ parent: fenced(FENCED_TEXT) })), passes("tasks"));
  assert.deepEqual(
    splitLint(split({ parent: fenced(FENCED_TEXT).replace("````markdown", "````") })),
    passes("tasks"),
  );
});

test("a parent in a <details> block fails parent", () => {
  const details = `<details>\n<summary>Design gains the example</summary>\n\n${fenced(FENCED_TEXT)}\n\n</details>`;
  const found = splitLint(split({ parent: details }));
  assert.deepEqual([found.ok, codesOf(found.reasons), found.outcome], [false, ["parent"], null]);
});

test("each broken rule fails with exactly its code", () => {
  const rows: readonly (readonly [string, Partial<Parts>])[] = [
    ["sections", { roadmap: "Road map" }],
    ["task", { tasks: "### T1. Rename foo\n\nJudged alone: the rename.\n" }],
    ["task", { tasks: TASK.replace("T1.", "T2.") }],
    ["task", { tasks: TASK.replace("After: none", "After: T4") }],
    ["task", { tasks: "Rename foo." }],
    ["task", { tasks: `None.\n\n${TASK}` }],
    ["task", { tasks: `None. It is done.\n\n${TASK}` }],
    ["task", { tasks: "Nonesuch." }],
    [
      "parent",
      {
        parent: fenced(FENCED_TEXT.replace("```markdown\n## Example\n```", "x")).replaceAll(
          "````",
          "```",
        ),
      },
    ],
    ["parent", { parent: `${fenced(FENCED_TEXT)}\n\nMore text.` }],
    ["parent", { parent: fenced(FENCED_TEXT.replace("## Goal\n\nRename foo.\n\n", "")) }],
    ["parent", { parent: `${fenced(FENCED_TEXT)}\n\n${fenced("more")}` }],
    ["edge", { edges: "- drop #9: why" }],
    ["outcome", { decisions: decision(3, " ") }],
    ["outcome", { edges: "- add #9: it waits on #9" }],
    [
      "outcome",
      { tasks: NO_TASKS, parent: fenced(FENCED_TEXT), edges: "- add #9: the rename needs it" },
    ],
    ["outcome", { tasks: NO_TASKS, edges: "- remove #9: it no longer waits" }],
    [
      "decision-shape",
      {
        tasks: NO_TASKS,
        decisions: decision(3, " ").replace(/- \[ \] `baz`\n.*\n$/u, ""),
      },
    ],
    [
      "only-you-know",
      {
        tasks: NO_TASKS,
        decisions: decision(3, " ").replace("Only you know: the name the callers use.\n\n", ""),
      },
    ],
    ["decision-ticked", { tasks: NO_TASKS, decisions: decision(3, "x") }],
    ["decision-ticked", { tasks: NO_TASKS, decisions: decision(3, "x", "x") }],
  ];
  for (const [code, parts] of rows) {
    const found = splitLint(split(parts));
    assert.deepEqual(
      [found.ok, codesOf(found.reasons), found.outcome],
      [false, [code], null],
      `${code}: ${JSON.stringify(parts)}`,
    );
  }
});

const PARENT_BODY =
  "From: `main`\nRoadmap: `roadmap.md` Rename\n\n## Order\n\n1. #2\n\n## Goal\n\nOld goal.\n\n## Design\n\nOld design.\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nOld.\n";

test("splitParent keeps the lines above ## Goal and replaces the sections from ## Goal on", () => {
  assert.deepEqual(splitParent(PARENT_BODY, split({ parent: fenced(FENCED_TEXT) })), {
    kind: "ok",
    text: `From: \`main\`\nRoadmap: \`roadmap.md\` Rename\n\n## Order\n\n1. #2\n\n${FENCED_TEXT}\n`,
  });
});

test("splitParent puts the decisions in place of None. and after the parent's own", () => {
  const open = decision(2, " ");
  const blocks = open.trimEnd();
  assert.deepEqual(splitParent(PARENT_BODY, split({ tasks: NO_TASKS, decisions: open })), {
    kind: "ok",
    text: PARENT_BODY.replace("## Decisions\n\nNone.\n", `## Decisions\n\n${blocks}\n`),
  });
  const own = decision(1, "x").trimEnd();
  const withOwn = PARENT_BODY.replace("## Decisions\n\nNone.\n", `## Decisions\n\n${own}\n`);
  assert.deepEqual(splitParent(withOwn, split({ tasks: NO_TASKS, decisions: open })), {
    kind: "ok",
    text: PARENT_BODY.replace("## Decisions\n\nNone.\n", `## Decisions\n\n${own}\n\n${blocks}\n`),
  });
  assert.deepEqual(
    splitParent("From: `main`\n\n## Goal\n\nx\n", split({ tasks: NO_TASKS, decisions: open })),
    { kind: "error", message: "the parent body has no ## Decisions heading" },
  );
});

test("splitParent leaves the sections alone when ## Parent is unchanged", () => {
  assert.deepEqual(splitParent(PARENT_BODY.replaceAll("\n", "\r\n"), split()), {
    kind: "ok",
    text: PARENT_BODY,
  });
});

test("splitParent fails on a decision not above the parent's highest", () => {
  const withOwn = PARENT_BODY.replace(
    "## Decisions\n\nNone.\n",
    `## Decisions\n\n${decision(1, "x")}\n${decision(2, "x")}\n`,
  );
  assert.deepEqual(
    splitParent(
      withOwn,
      split({ tasks: NO_TASKS, decisions: `${decision(3, " ")}\n${decision(2, " ")}` }),
    ),
    { kind: "error", message: "the split's D2 is not above the parent's highest, D2" },
  );
  assert.equal(
    splitParent(withOwn, split({ tasks: NO_TASKS, decisions: decision(3, " ") })).kind,
    "ok",
  );
  assert.equal(
    splitParent(PARENT_BODY, split({ tasks: NO_TASKS, decisions: decision(1, " ") })).kind,
    "ok",
  );
});

test("splitParent reads a ## Decisions the lint passes as None. as None., trailing space included", () => {
  const withOwn = PARENT_BODY.replace(
    "## Decisions\n\nNone.\n",
    `## Decisions\n\n${decision(1, "x")}\n`,
  );
  const spaced = split({ decisions: "None. " });
  assert.deepEqual(splitLint(spaced), passes("tasks"));
  assert.deepEqual(splitParent(withOwn, spaced), { kind: "ok", text: withOwn });
});
