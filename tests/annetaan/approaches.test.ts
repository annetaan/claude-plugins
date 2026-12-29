import { test } from "node:test";
import assert from "node:assert/strict";
import {
  approachesOf,
  approachStep,
  designReasons,
  optionsReasons,
  withApproaches,
} from "../../plugins/annetaan/scripts/pure/approaches.ts";

const option = (id: string): string => `### ${id} Option ${id}\n\nWhat it is.\n`;

const fork = (number: number, ids: readonly string[], dropped = "Dropped: none"): string =>
  `## ${number}. Fork ${number}\n\n${ids.map(option).join("\n")}\n${dropped}\n`;

const optionsText = (...forks: readonly string[]): string => `# Options\n\n${forks.join("\n")}`;

const TWO = optionsText(
  fork(1, ["1.1", "1.2"], "Dropped:\n- A third: the second\n  with a detail"),
  fork(2, ["2.1", "2.3"]),
);
const NO_FORK = "# Options\n\nNo fork: one option is serious.\n";

const WIDENED = { "approaches/widen-claude.md": "x", "approaches/widen-agy.md": "Not run: why" };
const NARROWED = { ...WIDENED, "approaches/options.md": TWO };
const DEEP = {
  ...NARROWED,
  "approaches/option-1-1.md": "x",
  "approaches/option-1-2.md": "x",
  "approaches/option-2-1.md": "x",
  "approaches/option-2-3.md": "x",
};
const CHOSEN = { ...DEEP, "approaches/comparison.md": "x" };
const DOUBTED = { ...CHOSEN, "approaches/doubt.md": "x" };

const CLAUDE = { kind: "widen", runner: "claude" } as const;
const AGY = { kind: "widen", runner: "agy" } as const;
const deepen = (id: string) => ({ kind: "deepen", option: id }) as const;

test("approachStep gives the first step whose file is missing or blank, with a call per missing file", () => {
  const cases: readonly (readonly [
    Readonly<Record<string, string>>,
    string,
    readonly unknown[],
  ])[] = [
    [{ "approaches/fork.md": "x" }, "widen", [CLAUDE, AGY]],
    [{ "approaches/widen-claude.md": "x" }, "widen", [AGY]],
    [{ ...DOUBTED, "approaches/widen-claude.md": " \n" }, "widen", [CLAUDE]],
    [WIDENED, "narrow", []],
    [{ ...WIDENED, "approaches/options.md": "\n" }, "narrow", []],
    [NARROWED, "deepen", ["1.1", "1.2", "2.1", "2.3"].map(deepen)],
    [{ ...DEEP, "approaches/option-2-1.md": "" }, "deepen", [deepen("2.1")]],
    [DEEP, "choose", []],
    [CHOSEN, "doubt", [{ kind: "doubt" }]],
    [DOUBTED, "settle", []],
    [{ ...WIDENED, "approaches/options.md": NO_FORK }, "settle", []],
  ];
  for (const [files, step, calls] of cases) {
    assert.deepEqual(approachStep(Object.freeze(files)), { step, calls });
  }
});

test("an option added late gives deepen for it alone, while choosing and after the doubt", () => {
  const added = optionsText(fork(1, ["1.1", "1.2", "1.3"]), fork(2, ["2.1", "2.3"]));
  for (const files of [DEEP, DOUBTED]) {
    assert.deepEqual(approachStep({ ...files, "approaches/options.md": added }), {
      step: "deepen",
      calls: [deepen("1.3")],
    });
  }
});

test("options.md out of shape is malformed with its reasons", () => {
  const found = approachStep({ ...WIDENED, "approaches/options.md": "# Options\n" });
  assert.equal(found.step, "malformed");
  assert.deepEqual(found.step === "malformed" && found.reasons.map(({ code }) => code), ["forks"]);
});

const codes = (reasons: readonly { readonly code: string }[]): readonly string[] =>
  reasons.map(({ code }) => code);

test("optionsReasons passes forks of 2 to 4 options and a No fork: line alone", () => {
  for (const text of [
    TWO,
    TWO.replaceAll("\n", "\r\n"),
    NO_FORK,
    optionsText(fork(1, ["1.1", "1.2", "1.3", "1.4"])),
    optionsText(
      fork(1, ["1.1", "1.2"], "```text\n## 9. in a fence\nDropped: none\n```\n\nDropped: none"),
    ),
  ]) {
    assert.deepEqual(optionsReasons(text), [], text);
  }
});

test("optionsReasons names each fault of options.md", () => {
  const cases: readonly (readonly [string, readonly string[]])[] = [
    ["", ["forks"]],
    ["# Options\n\nNo fork:\n", ["forks"]],
    [`${NO_FORK}\n${fork(1, ["1.1", "1.2"])}`, ["forks"]],
    [`${NO_FORK}\nMore.\n`, ["forks"]],
    [TWO.replace("# Options", "# Forks"), ["forks"]],
    [optionsText(fork(2, ["2.1", "2.2"])), ["forks", "options"]],
    [optionsText(fork(1, ["1.1"])), ["options"]],
    [optionsText(fork(1, ["1.1", "1.2", "1.3", "1.4", "1.5"])), ["options"]],
    [optionsText(fork(1, ["1.1", "1.1"])), ["options"]],
    [optionsText(fork(1, ["1.1", "2.1"])), ["options"]],
    [optionsText(fork(1, ["1.1", "1.2"], "")), ["dropped"]],
    [optionsText(fork(1, ["1.1", "1.2"], "Dropped:")), ["dropped"]],
    [optionsText(fork(1, ["1.1", "1.2"], "Dropped:\n- A third")), ["dropped"]],
    [optionsText(fork(1, ["1.1", "1.2"], "Dropped: none\n\nDropped: none")), ["dropped"]],
    [optionsText(fork(1, ["1.1", "1.2"], "Dropped: none\n- A third: why")), ["dropped"]],
  ];
  for (const [text, want] of cases) {
    assert.deepEqual(codes(optionsReasons(text)), want, text);
  }
});

const TABLE = "| Option | What it costs |\n| --- | --- |\n| One file | a lock |";
const LINES = "Recommended: One file, because x\nOthers lose: A store, y\nOverturned by: z";
const block = (name: string, body = `${TABLE}\n\n${LINES}`): string => `### ${name}\n\n${body}\n`;
const design = (section: string): string =>
  `# Design\n\n## Approaches\n\n${section}\n\n## Files\n\n- \`a\`: wide\n`;
const LINE = "No fork: easy to take back.";

test("designReasons passes a No fork: line alone, and blocks with or without an answer", () => {
  for (const text of [
    design(LINE),
    design(LINE).replaceAll("\n", "\r\n"),
    design(block("A")),
    design(`${block("A")}Answered: One file (by model)\n\n${block("B")}`),
    design(`Widened on one model alone: agy unavailable\n\n${block("A")}`),
    `${design(LINE)}\n\`\`\`markdown\n## Approaches\n\`\`\`\n`,
  ]) {
    assert.deepEqual(designReasons(text), [], text);
  }
});

test("designReasons gives approaches for a section that is missing, stands twice or is out of shape", () => {
  for (const text of [
    "# Design\n",
    "# Design\n\n```\n## Approaches\n\nNo fork: in a fence\n```\n",
    `${design(LINE)}\n## Approaches\n\n${LINE}\n`,
    design(""),
    design("No fork:"),
    design(`${LINE}\n\n${block("A")}`),
    design(`${LINE}\n\nMore.`),
    design(`${block("A")}\n${LINE}`),
    design(`Some text.\n\n${block("A")}`),
    design(block("A", LINES)),
    design(`${block("A")}\n${block("B", LINES)}`),
    ...LINES.split("\n").flatMap((line) => [
      design(block("A", `${TABLE}\n\n${LINES.replace(line, "")}`)),
      design(block("A", `${TABLE}\n\n${LINES.replace(line, `${line.split(":")[0]}:`)}`)),
    ]),
  ]) {
    assert.deepEqual(codes(designReasons(text)), ["approaches"], text);
  }
});

test("withApproaches puts the section of the design last, in place of one already there", () => {
  const section = approachesOf(design(block("A"))) ?? [];
  assert.equal(section[0], "## Approaches");
  assert.equal(section.at(-1), "Overturned by: z");
  assert.equal(approachesOf("# Design\n"), null);
  const log = Object.freeze([
    "## What changed",
    "",
    "## Approaches",
    "",
    LINE,
    "",
    "## Run",
    "x",
    "",
  ]);
  const once = withApproaches(log, section);
  assert.deepEqual(once, ["## What changed", "", "## Run", "x", "", ...section]);
  assert.deepEqual(withApproaches(once, section), once);
});
