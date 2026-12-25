import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decisions,
  fencedLines,
  FIXES,
  lint,
  roadmapOf,
} from "../../plugins/annetaan/scripts/pure/issue-body.ts";
import { codesOf } from "./lint-codes.ts";

test("every lint reason carries a fix that names the shape to write", () => {
  for (const [code, fix] of Object.entries(FIXES)) {
    assert.match(fix, /`[^`]+`/u, code);
  }
  assert.match(
    FIXES.sections,
    /`## Goal`, `## Design`, `## Decisions`, `## Out of scope`, in this order/u,
  );
  assert.match(FIXES.roadmap, /`docs\/ROADMAP\.md`/u);
});

const decision = (box: string): string =>
  `### D1. どちらの名前にするか\n\n呼び出し側が変わる。\n\nOnly you know: 呼び出し側の名前。\n\n- [${box}] \`bar\` (recommended)\n  - 公開名は \`bar\`\n- [ ] \`baz\`\n  - 公開名は \`baz\`\n`;

const ROADMAP = "Roadmap: `docs/roadmap.md` Retry settings\n\n";

const body = (decisionsText = "None.", head = "", goal = "名前を変える。"): string =>
  `${head}## Goal\n\n${goal}\n\n## Design\n\ny\n\n## Decisions\n\n${decisionsText}\n\n## Out of scope\n\nなし。\n`;

test("a body in the format passes the lint, with CRLF line ends too", () => {
  for (const text of [
    body(),
    body("None.", ROADMAP),
    body(decision("x")),
    body().replaceAll("\n", "\r\n"),
  ]) {
    assert.deepEqual(lint(text), { ok: true, reasons: [] });
  }
});

test("no body fails every rule an empty text breaks", () => {
  assert.deepEqual(codesOf(lint(null).reasons), ["sections", "decision-shape"]);
});

test("an open decision written in Japanese fails decisions-open", () => {
  assert.deepEqual(codesOf(lint(body(decision(" "))).reasons), ["decisions-open"]);
});

test("a decision with a Try it line and three options lints as one without the line", () => {
  const text = `### D1. How should the settings screen be laid out?

Only you know: how your users expect the settings to feel
Try it: a small HTML page per option with the draft settings screen

- [ ] One long page (recommended)
  Everything on one scrolling page.
- [ ] Tabs
  One tab per group.
- [ ] A wizard
  One step per group.
`;
  assert.deepEqual(codesOf(lint(body(text)).reasons), ["decisions-open"]);
  assert.equal(decisions(text)[0]?.options, 3);
});

test("a heading or a Roadmap: line inside a fence is neither", () => {
  assert.deepEqual(lint(body("None.", "", "```markdown\n## Example\n```")), {
    ok: true,
    reasons: [],
  });
  assert.deepEqual(codesOf(lint(body("None.", "Roadmap: `notes.md` X\n\n")).reasons), ["roadmap"]);
  assert.deepEqual(lint(body("None.", "```\nRoadmap: `notes.md` X\n```\n\n")).reasons, []);
});

test("roadmapOf reads the line above the first section, takes a leading ./ off the path and gives null for any other", () => {
  const line = (text: string): unknown => roadmapOf(body("None.", `${text}\n\n`));
  const entry = { path: "docs/roadmap.md", entry: "Retry settings" };
  assert.deepEqual(line("Roadmap: `docs/roadmap.md` Retry settings"), entry);
  assert.deepEqual(line("Roadmap: `./docs/roadmap.md` Retry settings"), entry);
  assert.equal(line("Roadmap: `notes.md` Retry settings"), null);
  assert.equal(line("Roadmap: `docs/roadmap.md`"), null);
  assert.equal(line(""), null);
  assert.equal(roadmapOf(body("None.", "", "Roadmap: `docs/roadmap.md` X")), null);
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
