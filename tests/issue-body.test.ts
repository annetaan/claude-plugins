import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendModelDecisions,
  decisionCounts,
  decisions,
  fencedLines,
  fromOf,
  lint,
  orderOf,
  FIXES,
  PARENT_SECTIONS_FIX,
  parentLint,
  parseBody,
  rawSections,
  SECTIONS_FIX,
  titled,
} from "../plugins/annetaan/scripts/pure/issue-body.ts";
import { codesOf } from "./lint-codes.ts";

test("every lint reason of a body or a split carries a fix that names the shape to write", () => {
  for (const [code, fix] of Object.entries(FIXES)) {
    assert.match(fix, /`[^`]+`/u, code);
  }
  assert.match(
    SECTIONS_FIX,
    /`## Goal`, `## Design`, `## Acceptance criteria`, `## Decisions`, `## Out of scope`, in this order/u,
  );
  assert.match(FIXES.roadmap, /`docs\/ROADMAP\.md`/u);
});

const decision = (box: string): string =>
  `### D1. どちらの名前にするか\n\n呼び出し側が変わる。\n\nOnly you know: 呼び出し側の名前。\n\n- [${box}] \`bar\` (recommended)\n  - 公開名は \`bar\`\n- [ ] \`baz\`\n  - 公開名は \`baz\`\n`;

const body = (design: string, decisions = "None."): string =>
  `## Goal\n\n名前を変える。\n\n## Design\n\n${design}\n\n## Acceptance criteria\n\n- \`foo\` が変わる。\n\n## Decisions\n\n${decisions}\n\n## Out of scope\n\nなし。\n`;

const parent = (order: string): string =>
  `From: \`main\`\n\n## Order\n\n${order}\n\n## Goal\n\nx\n\n## Design\n\ny\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nz\n`;

test("a body in the format passes the lint", () => {
  assert.deepEqual(lint(parseBody(body("- `src/app.ts` (changed; has: foo): foo を変える。"))), {
    ok: true,
    reasons: [],
  });
});

test("a stub fails with stub alone", () => {
  const stub = lint(parseBody(body("To be drawn.")));
  assert.deepEqual([stub.ok, codesOf(stub.reasons)], [false, ["stub"]]);
});

test("a pointer by line number fails line-number, a URL with a port does not", () => {
  assert.deepEqual(
    codesOf(lint(parseBody(body("- `src/app.ts` (changed): see src/app.ts:12"))).reasons),
    ["line-number"],
  );
  assert.deepEqual(
    lint(parseBody(body("- `src/app.ts` (changed): see http://localhost:8080/x"))).reasons,
    [],
  );
});

test("an open decision written in Japanese fails decisions-open and counts as open", () => {
  const parsed = parseBody(body("- `src/app.ts` (changed; has: foo): foo", decision(" ")));
  assert.deepEqual(codesOf(lint(parsed).reasons), ["decisions-open"]);
  assert.deepEqual(decisionCounts(parsed.decs), {
    total: 1,
    settled: 0,
    open: 1,
    contradictory: 0,
    byModel: 0,
    overturned: 0,
  });
  assert.equal(titled("名前を変える (0/2)", decisionCounts(parsed.decs)), "名前を変える (0/1)");
});

const TRY_IT = `## Goal

Show the settings screen.

## Design

- \`src/settings.ts\` (added): the settings screen

## Acceptance criteria

- \`npm test -- settings\` exits 0

## Decisions

### D1. How should the settings screen be laid out?

Only you know: how your users expect the settings to feel
Try it: a small HTML page per option with the draft settings screen

- [ ] One long page (recommended)
  Everything on one scrolling page.
- [ ] Tabs
  One tab per group.
- [ ] A wizard
  One step per group.

## Out of scope

None.
`;

test("a decision with a Try it line lints as one without it", () => {
  assert.deepEqual(codesOf(lint(parseBody(TRY_IT)).reasons), ["decisions-open"]);
  assert.equal(decisions(TRY_IT)[0]?.options, 3);
});

test("1. #12です under ## Order is no order line", () => {
  assert.deepEqual(orderOf(parent("1. #12です")), []);
  assert.deepEqual(orderOf(parent("1. #12\n2. #3")), [12, 3]);
  assert.deepEqual(codesOf(parentLint(parseBody(parent("1. #12です"))).reasons), ["order"]);
  assert.deepEqual(parentLint(parseBody(parent("1. #12"))), { ok: true, reasons: [] });
});

test("a parent with no From: line and its Order after Goal fails from and sections", () => {
  const text =
    "## Goal\n\nx\n\n## Order\n\n1. #2\n\n## Design\n\ny\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nz\n";
  const { reasons } = parentLint(parseBody(text));
  assert.deepEqual(codesOf(reasons), ["from", "sections"]);
  assert.equal(reasons[1]?.fix, PARENT_SECTIONS_FIX);
  assert.match(PARENT_SECTIONS_FIX, /optional `## Order` before `## Goal`/u);
});

test("a Base: line or an unquoted From: line fails from, and fromOf reads neither", () => {
  assert.equal(fromOf(parent("1. #12")), "main");
  for (const head of ["Base: `pj/1` from `main`", "From: main"]) {
    const text = parent("1. #12").replace("From: `main`", head);
    assert.equal(fromOf(text), null, head);
    assert.deepEqual(codesOf(parentLint(parseBody(text)).reasons), ["from"], head);
  }
});

test("has: holds the last part of each name and keeps Japanese letters whole", () => {
  const parsed = parseBody(body("- `src/app.ts` (changed; has: foo日本, a.b, parse, x.parse): x"));
  assert.deepEqual(parsed.files[0]?.has, ["foo日本", "b", "parse"]);
  assert.deepEqual(lint(parsed), { ok: true, reasons: [] });
});

test("has fails on a has: field the entry cannot take, and file-entry on other text in the parentheses", () => {
  for (const entry of [
    "- `src/app.ts` (added; has: foo): x",
    "- `src/app.ts` (deleted; has: foo): x",
    "- `docs/guide.md` (changed; has: foo): x",
    "- `src/app.ts` (changed; has:): x",
    "- `src/app.ts` (changed; has: `foo`): x",
    "- `src/app.ts` (changed; has: foo()): x",
    "- `src/app.ts` (changed; has: 計算): x",
  ]) {
    const parsed = parseBody(body(entry));
    assert.deepEqual(codesOf(lint(parsed).reasons), ["has"], entry);
    assert.deepEqual(parsed.files[0]?.has, [], entry);
  }
  const other = body("- `src/app.ts` (changed; foo): x\n- `src/b.ts` (changed): y");
  assert.deepEqual(codesOf(lint(parseBody(other)).reasons), ["file-entry"]);
});

test("a three-backtick line inside a four-backtick fence does not close it", () => {
  const text = [
    "## Tasks",
    "",
    "x",
    "",
    "## Parent",
    "",
    "````markdown",
    "## Goal",
    "",
    "```markdown",
    "## Example",
    "```",
    "",
    "````",
    "",
    "## Edges",
    "",
    "None.",
  ].join("\n");
  assert.deepEqual(rawSections(text).order, ["Tasks", "Parent", "Edges"]);
});

test("a fence closes only at a run of backticks alone at least as long as the one that opened it", () => {
  assert.deepEqual(fencedLines(["```", "a", "````", "b"]), [true, true, true, false]);
  assert.deepEqual(fencedLines(["````", "a", "````markdown", "```", "b", "````", "c"]), [
    true,
    true,
    true,
    true,
    true,
    true,
    false,
  ]);
});

test("an unclosed fence runs to the end of the text", () => {
  assert.deepEqual(fencedLines(["x", "```", "a", "## b"]), [false, true, true, true]);
});

test("decisions reads the number of each ### D<n>.", () => {
  const text = `${decision("x").replace("### D1.", "### D2.")}\n${decision(" ").replace("### D1.", "### D7.")}`;
  assert.deepEqual(
    decisions(text).map((d) => d.number),
    [2, 7],
  );
});

const picked = (n: number, first: string, second: string): string =>
  `### D${n}. どちらの名前にするか\n\n呼び出し側が変わる。\n\nOnly you know: 呼び出し側の名前。\n\n- ${first}\n  - 公開名は \`bar\`\n- ${second}\n  - 公開名は \`baz\`\n`;

const MODEL = picked(1, "[x] `bar` (recommended) (by model)", "[ ] `baz`");
const OVERTURNED = picked(1, "[ ] `bar` (recommended) (by model)", "[x] `baz`");

test("a decision ticked (by model) on its recommended option is model-picked, and one a human ticked over it is overturned", () => {
  const [model] = decisions(MODEL);
  assert.deepEqual(model, {
    number: 1,
    question: "どちらの名前にするか",
    option: "`bar` (recommended)",
    checked: 1,
    options: 2,
    recommended: 1,
    onlyYouKnow: true,
    optionLines: true,
    byModel: 1,
    byModelBad: false,
    modelPicked: true,
    overturned: false,
  });
  const [overturned] = decisions(OVERTURNED);
  assert.deepEqual(
    [overturned?.option, overturned?.modelPicked, overturned?.overturned],
    ["`bar` (recommended)", false, true],
  );
  const [human] = decisions(decision("x"));
  assert.deepEqual(
    [human?.option, human?.byModel, human?.modelPicked, human?.overturned],
    [null, 0, false, false],
  );
  assert.deepEqual(decisionCounts(decisions(`${MODEL}\n${OVERTURNED.replace("D1.", "D2.")}`)), {
    total: 2,
    settled: 2,
    open: 0,
    contradictory: 0,
    byModel: 1,
    overturned: 1,
  });
});

test("a (by model) decision, ticked or overturned, fails the sub-issue lint with decision-by-model alone and passes the parent lint", () => {
  for (const text of [MODEL, OVERTURNED]) {
    assert.deepEqual(
      codesOf(lint(parseBody(body("- `src/app.ts` (changed): foo", text))).reasons),
      ["decision-by-model"],
      text,
    );
    assert.deepEqual(
      parentLint(parseBody(parent("1. #8").replace("None.", text))).reasons,
      [],
      text,
    );
  }
});

test("(by model) off the recommended option or on two options fails decision-shape, and neither picks nor overturns", () => {
  const rows = [
    picked(1, "[ ] `bar` (recommended)", "[x] `baz` (by model)"),
    picked(1, "[x] `bar` (recommended) (by model)", "[ ] `baz` (by model)"),
  ];
  for (const text of rows) {
    const [d] = decisions(text);
    assert.deepEqual([d?.byModelBad, d?.modelPicked, d?.overturned], [true, false, false], text);
    assert.deepEqual(
      codesOf(lint(parseBody(body("- `src/app.ts` (changed): foo", text))).reasons),
      ["decision-by-model", "decision-shape"],
      text,
    );
    assert.equal(decisionCounts(decisions(text)).byModel, 0, text);
  }
});

const parentWith = (decisionsText: string): string =>
  parent("1. #8").replace("## Decisions\n\nNone.\n", `## Decisions\n\n${decisionsText}`);

test("appendModelDecisions numbers the decisions after the parent's highest and puts them in place of None. or after the parent's own", () => {
  const second = picked(7, "[x] `qux` (recommended) (by model)", "[ ] `quux`");
  const fencedHead = "```\n### D9. not a decision\n```\n";
  const text = `${MODEL.replace("D1.", "D5.")}\n${fencedHead}\n${second}`;
  const renumbered = `${MODEL}\n${fencedHead}\n${second.replace("D7.", "D2.").trimEnd()}`;
  assert.deepEqual(appendModelDecisions(parent("1. #8"), text), {
    kind: "ok",
    text: parentWith(`${renumbered}\n`),
    numbers: [1, 2],
  });
  const own = `${decision("x")}\n${OVERTURNED.replace("D1.", "D2.")}`;
  const shifted = renumbered.replace("### D1.", "### D3.").replace("### D2.", "### D4.");
  assert.deepEqual(appendModelDecisions(parentWith(own), text), {
    kind: "ok",
    text: parentWith(`${own.trimEnd()}\n\n${shifted}\n`),
    numbers: [3, 4],
  });
});

test("appendModelDecisions refuses an unticked, a human-ticked or a malformed (by model) decision, and a parent with no ## Decisions", () => {
  const rows: readonly (readonly [string, readonly string[]])[] = [
    [decision(" "), ["decision-ticked"]],
    [decision("x"), ["decision-ticked"]],
    [OVERTURNED, ["decision-ticked"]],
    [picked(1, "[ ] `bar` (recommended) (by model)", "[ ] `baz`"), ["decision-ticked"]],
    [picked(1, "[x] `bar` (recommended) (by model)", "[x] `baz`"), ["decision-ticked"]],
    [picked(1, "[ ] `bar` (recommended)", "[x] `baz` (by model)"), ["decision-shape"]],
    [MODEL.replace("Only you know: 呼び出し側の名前。\n\n", ""), ["only-you-know"]],
    [MODEL.replace("\n  - 公開名は `baz`", ""), ["option-shape"]],
    ["None.", ["decision-shape"]],
    [`## Decisions\n\n${MODEL}`, ["sections"]],
    [`${MODEL}\n## Notes\n\nmore\n`, ["sections"]],
    [`${MODEL}\n\`\`\`ts\nconst bar = 1;\n`, ["sections"]],
  ];
  for (const [text, codes] of rows) {
    const out = appendModelDecisions(parent("1. #8"), text);
    assert.deepEqual(out.kind === "lint" ? codesOf(out.reasons) : out, codes, text);
  }
  assert.deepEqual(appendModelDecisions("From: `main`\n\n## Goal\n\nx\n", MODEL), {
    kind: "error",
    message: "the parent body has no ## Decisions heading",
  });
});
