import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { splitLint, splitParent } from "../plugins/annetaan/scripts/pure/split-file.ts";
import { codesOf } from "./lint-codes.ts";

const decision = (n: number, box: string, other = " "): string =>
  `### D${n}. Which name?\n\nIt changes the export.\n\nOnly you know: the name the callers use.\n\n- [${box}] \`bar\` (recommended)\n  - the export is \`bar\`\n- [${other}] \`baz\`\n  - the export is \`baz\`\n`;

const byModel = (n: number, first = "[x] `bar` (recommended) (by model)", second = "[ ] `baz`") =>
  `### D${n}. Which name?\n\nIt changes the export.\n\nOnly you know: the name the callers use.\n\n- ${first}\n  - the export is \`bar\`\n- ${second}\n  - the export is \`baz\`\n`;

const TASK = "### T1. Rename foo\n\nAfter: none\nReason: whole\n\nRename foo to bar.\n";

const task = (k: number, after: string, reason: string): string =>
  `### T${k}. Part ${k}\n\nAfter: ${after}\nReason: ${reason}\n\nPart ${k} of the work.\n`;

const tasks = (...blocks: readonly string[]): string => blocks.join("\n");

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
        tasks: tasks(
          task(1, "none", "risk: the rename reaches users first"),
          task(2, "T1", "decision: the callers wait on the name D3 picks"),
        ),
        parent: fenced(FENCED_TEXT),
        edges: "- remove #9: it no longer waits",
      }),
    ),
    passes("tasks"),
  );
});

test("a split of one task passes with whole, with or without why", () => {
  assert.deepEqual(splitLint(split({ tasks: task(1, "none", "whole") })), passes("tasks"));
  assert.deepEqual(
    splitLint(split({ tasks: task(1, "none", "whole: the rename and its callers are coupled") })),
    passes("tasks"),
  );
});

test("each Reason: shape that project.sh --help gives for the split passes the lint", () => {
  const help = spawnSync(
    "bash",
    [join(import.meta.dirname, "../plugins/annetaan/scripts/project.sh"), "--help"],
    { encoding: "utf8" },
  ).stdout;
  const block = help.slice(help.indexOf("split, for --split-lint"));
  const shapes = block
    .slice(0, block.indexOf("\nroadmap file"))
    .split("\n")
    .filter((line) => line.trim().startsWith("Reason:"))
    .flatMap((line) => [
      ...line.matchAll(/\b((?:whole|decision|risk|parallel)(?:: <why>)?)(?![a-z])/gu),
    ])
    .map((found) => (found[1] ?? "").replace("<why>", "the why"));
  assert.deepEqual([...new Set(shapes)].toSorted(), [
    "decision: the why",
    "parallel: the why",
    "risk: the why",
    "whole",
    "whole: the why",
  ]);
  for (const shape of shapes.filter((s) => s.startsWith("whole"))) {
    assert.deepEqual(splitLint(split({ tasks: task(1, "none", shape) })), passes("tasks"), shape);
  }
  for (const shape of shapes.filter((s) => !s.startsWith("whole"))) {
    assert.deepEqual(
      splitLint(split({ tasks: tasks(task(1, "none", shape), task(2, "none", shape)) })),
      passes("tasks"),
      shape,
    );
  }
});

test("a split of two or more tasks passes with a decision, risk or parallel reason on each", () => {
  const rows: readonly string[] = [
    tasks(task(1, "none", "parallel: the parser"), task(2, "none", "parallel: the printer")),
    tasks(
      task(1, "none", "parallel: the parser"),
      task(2, "none", "parallel: the printer"),
      task(3, "T1, T2", "parallel: the command that joins them"),
    ),
    tasks(task(1, "none", "decision: D3 sits between"), task(2, "T1", "decision: D3 picks it")),
    tasks(task(1, "none", "risk: the schema ships first"), task(2, "T1", "risk: the screen")),
    tasks(
      task(1, "none", "risk: the schema ships first"),
      task(2, "T1", "parallel: the screen"),
      task(3, "T1", "parallel: the export"),
    ),
  ];
  for (const text of rows) {
    assert.deepEqual(splitLint(split({ tasks: text })), passes("tasks"), text);
  }
});

test("a Reason: line that does not fit the number of tasks or their order fails task", () => {
  const rows: readonly string[] = [
    task(1, "none", "decision: D3 sits between"),
    task(1, "none", "risk: the schema ships first"),
    task(1, "none", "parallel: the parser"),
    task(1, "none", "whole because it is one"),
    task(1, "none", "Whole"),
    task(1, "none", "size: it is large"),
    task(1, "none", "decision:"),
    task(1, "none", "whole:"),
    task(1, "none", "").replace("Reason: \n", ""),
    tasks(task(1, "none", "whole"), task(2, "none", "whole")),
    tasks(task(1, "none", "parallel: the parser"), task(2, "none", "whole")),
    tasks(task(1, "none", "decision: D3"), task(2, "none", "decision:")),
    tasks(task(1, "none", "risk: first"), task(2, "none", "risk")),
    tasks(task(1, "none", "parallel: the parser"), task(2, "T1", "parallel: the printer")),
    tasks(
      task(1, "none", "risk: the schema ships first"),
      task(2, "T1", "parallel: the screen"),
      task(3, "T2", "parallel: the export"),
    ),
    tasks(task(1, "T2", "parallel: the parser"), task(2, "T1", "parallel: the printer")),
  ];
  for (const text of rows) {
    const found = splitLint(split({ tasks: text }));
    assert.deepEqual(
      [found.ok, codesOf(found.reasons), found.outcome],
      [false, ["task"], null],
      text,
    );
  }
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

test("a decision the model ticked (recommended) (by model) rides along with tasks, and with an open decision in decide", () => {
  assert.deepEqual(splitLint(split({ decisions: byModel(3) })), passes("tasks"));
  assert.deepEqual(
    splitLint(split({ decisions: `${byModel(3)}\n${byModel(4)}` })),
    passes("tasks"),
  );
  assert.deepEqual(
    splitLint(split({ tasks: NO_TASKS, decisions: `${byModel(3)}\n${decision(4, " ")}` })),
    passes("decide"),
  );
  const alone = splitLint(split({ tasks: NO_TASKS, decisions: byModel(3) }));
  assert.deepEqual([alone.ok, codesOf(alone.reasons), alone.outcome], [false, ["outcome"], null]);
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
    ["task", { tasks: "### T1. Rename foo\n\nReason: whole\n" }],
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
    [
      "decision-ticked",
      { tasks: NO_TASKS, decisions: byModel(3, "[ ] `bar` (recommended) (by model)", "[x] `baz`") },
    ],
    [
      "decision-ticked",
      { tasks: NO_TASKS, decisions: byModel(3, "[ ] `bar` (recommended) (by model)") },
    ],
    ["decision-ticked", { tasks: NO_TASKS, decisions: byModel(3, undefined, "[x] `baz`") }],
    [
      "decision-shape",
      { tasks: NO_TASKS, decisions: byModel(3, "[ ] `bar` (recommended)", "[x] `baz` (by model)") },
    ],
    [
      "decision-shape",
      { tasks: NO_TASKS, decisions: byModel(3, undefined, "[ ] `baz` (by model)") },
    ],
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

test("splitParent puts the (by model) decisions of a split with tasks under the parent's ## Decisions", () => {
  const own = decision(1, "x").trimEnd();
  const withOwn = PARENT_BODY.replace("## Decisions\n\nNone.\n", `## Decisions\n\n${own}\n`);
  const model = byModel(2);
  assert.deepEqual(splitParent(withOwn, split({ decisions: model })), {
    kind: "ok",
    text: PARENT_BODY.replace(
      "## Decisions\n\nNone.\n",
      `## Decisions\n\n${own}\n\n${model.trimEnd()}\n`,
    ),
  });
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
