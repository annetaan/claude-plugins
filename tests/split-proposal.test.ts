import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type ParentComment,
  aboveParent,
  proposalLint,
  splitParent,
  splitView,
} from "../plugins/annetaan/scripts/pure/split-proposal.ts";

const decision = (n: number, box: string, other = " "): string =>
  `### D${n}. Which name?\n\nIt changes the export.\n\nOnly you know: the name the callers use.\n\n- [${box}] \`bar\` (recommended)\n  - the export is \`bar\`\n- [${other}] \`baz\`\n  - the export is \`baz\`\n`;

const TASK =
  "### T1. Rename foo\n\nAfter: none\nJudged alone: the rename on its own.\n\nRename foo to bar.\n";

const FENCED_TEXT =
  "## Goal\n\nRename foo.\n\n## Design\n\n```markdown\n## Example\n```\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nNothing.";

const fenced = (text: string): string =>
  `<details>\n<summary>Design gains the example</summary>\n\n\`\`\`\`markdown\n${text}\n\`\`\`\`\n\n</details>`;

type Parts = {
  readonly head: string;
  readonly waits: string;
  readonly tasks: string;
  readonly parent: string;
  readonly edges: string;
  readonly roadmap: string;
  readonly decisions: string;
  readonly approval: string;
};

const GOOD: Parts = {
  head: "**[pj-auto]** Split proposal",
  waits: "Waits on: #5",
  tasks: TASK,
  parent: "unchanged",
  edges: "None.",
  roadmap: "Roadmap",
  decisions: "None.",
  approval: "- [ ] File this split",
};

const proposal = (parts: Partial<Parts> = {}): string => {
  const p = { ...GOOD, ...parts };
  return `${p.head}\n${p.waits}\n\n## Tasks\n\n${p.tasks}\n\n## Parent\n\n${p.parent}\n\n## Edges\n\n${p.edges}\n\n## ${p.roadmap}\n\nNo roadmap task: the parent names no roadmap entry.\n\n## Decisions\n\n${p.decisions}\n\n## Approval\n\n${p.approval}\n`;
};

const comment = (createdAt: string, body: string, url = "u"): ParentComment => ({
  url,
  createdAt,
  updatedAt: createdAt,
  body,
});

test("a proposal with tasks passes the lint", () => {
  assert.deepEqual(proposalLint(proposal()), { ok: true, reasons: [] });
  assert.deepEqual(
    proposalLint(
      proposal({
        waits: "Waits on: #5, #6",
        tasks: `${TASK}\n### T2. Use bar\n\nAfter: T1\nJudged alone: the callers.\n`,
        edges: "- remove #9: it no longer waits",
        decisions: decision(3, " "),
      }),
    ),
    { ok: true, reasons: [] },
  );
});

test("a proposal with no tasks and no approval passes the lint", () => {
  assert.deepEqual(
    proposalLint(
      proposal({
        waits: "Waits on: none",
        tasks: "None.\n\nThe code already does this.",
        approval: "None.",
      }),
    ),
    { ok: true, reasons: [] },
  );
});

test("a ## Tasks that opens with None. and gives why on the same line passes the lint", () => {
  assert.deepEqual(
    proposalLint(proposal({ tasks: "None. The code already does this.", approval: "None." })),
    { ok: true, reasons: [] },
  );
  assert.deepEqual(
    proposalLint(
      proposal({
        tasks: "None. #1 can be split once #9 is merged.",
        edges: "- add #9: the rename needs its export",
      }),
    ),
    { ok: true, reasons: [] },
  );
});

test("a fenced parent holding a three-backtick block with a ## line passes the lint", () => {
  assert.deepEqual(proposalLint(proposal({ parent: fenced(FENCED_TEXT) })), {
    ok: true,
    reasons: [],
  });
});

test("each broken rule fails with exactly its code", () => {
  const rows: readonly (readonly [string, Partial<Parts>])[] = [
    ["marker", { head: "**[pj-auto]** Split" }],
    ["waits", { waits: "Waits on: 5" }],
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
      { parent: fenced(FENCED_TEXT).replace("<summary>Design gains the example</summary>\n", "") },
    ],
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
    ["edge", { edges: "- drop #9: why" }],
    ["add-with-tasks", { edges: "- add #9: it waits on #9" }],
    ["approval", { approval: "- [ ] File it" }],
    ["approval", { approval: "None." }],
    ["decision-shape", { decisions: decision(3, " ").replace(/- \[ \] `baz`\n.*\n$/u, "") }],
    [
      "only-you-know",
      { decisions: decision(3, " ").replace("Only you know: the name the callers use.\n\n", "") },
    ],
    ["decisions-contradictory", { decisions: decision(3, "x", "x") }],
  ];
  for (const [code, parts] of rows) {
    assert.deepEqual(proposalLint(proposal(parts)), { ok: false, reasons: [code] }, code);
  }
});

test("aboveParent is false for a D1 under a parent that has a D1", () => {
  const parent = `From: \`main\`\n\n## Goal\n\nx\n\n## Decisions\n\n${decision(1, "x")}\n## Out of scope\n\nz\n`;
  assert.equal(aboveParent(proposal({ decisions: decision(1, " ") }), parent), false);
  assert.equal(aboveParent(proposal({ decisions: decision(2, " ") }), parent), true);
  assert.equal(aboveParent(proposal({ decisions: decision(1, " ") }), "## Goal\n\nx\n"), true);
});

test("splitView is null with no proposal and reads the last of two", () => {
  assert.equal(splitView([comment("2026-01-01T00:00:00Z", "Looks good.")], [5]), null);
  const view = splitView(
    [
      comment("2026-01-01T00:00:00Z", proposal(), "first"),
      comment("2026-01-02T00:00:00Z", proposal({ waits: "Waits on: #5, #6" }), "second"),
    ],
    [6, 5],
  );
  assert.equal(view?.url, "second");
  assert.deepEqual(view?.waitsOn, [5, 6]);
  assert.equal(view?.stale, false);
});

test("splitView counts the decisions and reads approved", () => {
  const read = (approval: string) =>
    splitView(
      [
        comment(
          "2026-01-01T00:00:00Z",
          proposal({ decisions: `${decision(2, " ")}\n${decision(3, "x")}`, approval }).replaceAll(
            "\n",
            "\r\n",
          ),
        ),
      ],
      [5],
    );
  assert.deepEqual(read("- [x] File this split")?.decisions, {
    total: 2,
    settled: 1,
    open: 1,
    contradictory: 0,
  });
  assert.equal(read("- [x] File this split")?.approved, true);
  assert.equal(read("- [X] File this split")?.approved, true);
  assert.equal(read("- [ ] File this split")?.approved, false);
  assert.equal(read("None.")?.approved, false);
});

test("splitView is stale after a later comment with no marker, not after one with a marker, and when Waits on differs", () => {
  const first = comment("2026-01-02T00:00:00Z", proposal());
  const stale = (comments: readonly ParentComment[], waitsOn: readonly number[]) =>
    splitView(comments, waitsOn)?.stale;
  assert.equal(stale([comment("2026-01-01T00:00:00Z", "Earlier."), first], [5]), false);
  assert.equal(stale([first, comment("2026-01-03T00:00:00Z", "Split it in three.")], [5]), true);
  assert.equal(
    stale([first, comment("2026-01-03T00:00:00Z", "**[pj3-doctor]** Redrawn #7.")], [5]),
    false,
  );
  assert.equal(stale([first], [6]), true);
  assert.equal(stale([first], [5, 6]), true);
});

const PARENT_BODY =
  "From: `main`\nRoadmap: `roadmap.md` Rename\n\n## Order\n\n1. #2\n\n## Goal\n\nOld goal.\n\n## Design\n\nOld design.\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nOld.\n";

test("splitParent keeps the lines above ## Goal and replaces the sections from ## Goal on", () => {
  assert.deepEqual(splitParent(PARENT_BODY, proposal({ parent: fenced(FENCED_TEXT) })), {
    kind: "ok",
    text: `From: \`main\`\nRoadmap: \`roadmap.md\` Rename\n\n## Order\n\n1. #2\n\n${FENCED_TEXT}\n`,
  });
});

test("splitParent puts the decisions in place of None. and after the parent's own", () => {
  const ticked = `${decision(2, "x")}\nDecided: bar, because the callers use it.\n`;
  const blocks = ticked.trimEnd();
  assert.deepEqual(splitParent(PARENT_BODY, proposal({ decisions: ticked })), {
    kind: "ok",
    text: PARENT_BODY.replace("## Decisions\n\nNone.\n", `## Decisions\n\n${blocks}\n`),
  });
  const own = decision(1, "x").trimEnd();
  const withOwn = PARENT_BODY.replace("## Decisions\n\nNone.\n", `## Decisions\n\n${own}\n`);
  assert.deepEqual(splitParent(withOwn, proposal({ decisions: ticked })), {
    kind: "ok",
    text: PARENT_BODY.replace("## Decisions\n\nNone.\n", `## Decisions\n\n${own}\n\n${blocks}\n`),
  });
  assert.deepEqual(splitParent("From: `main`\n\n## Goal\n\nx\n", proposal({ decisions: ticked })), {
    kind: "error",
    message: "the parent body has no ## Decisions heading",
  });
});

test("splitParent leaves the sections alone when ## Parent is unchanged", () => {
  assert.deepEqual(splitParent(PARENT_BODY.replaceAll("\n", "\r\n"), proposal()), {
    kind: "ok",
    text: PARENT_BODY,
  });
});

test("splitParent reads a ## Decisions the lint passes as None. as None., trailing space included", () => {
  const withOwn = PARENT_BODY.replace(
    "## Decisions\n\nNone.\n",
    `## Decisions\n\n${decision(1, "x")}\n`,
  );
  const spaced = proposal({ decisions: "None. " });
  assert.deepEqual(proposalLint(spaced), { ok: true, reasons: [] });
  assert.deepEqual(splitParent(withOwn, spaced), { kind: "ok", text: withOwn });
});
