import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  parseSettings,
  RESERVED_LABELS,
  SETTINGS_PATH,
  usableOf,
  type DriveSettings,
} from "../../plugins/drive-issues/scripts/pure/drive-settings.ts";
import {
  DASHBOARD_LABELS,
  HOLD_LABELS,
} from "../../plugins/drive-issues/scripts/pure/issue-set.ts";
import { conflictingFiles } from "../../plugins/drive-issues/scripts/pure/deps-graph.ts";
import { LABELS as DRIVE_LABELS } from "../../plugins/drive-issues/scripts/pure/labels.ts";
import { LABELS } from "../../plugins/annetaan/scripts/pure/github-issue.ts";
import { kindOf } from "../../tools/settled-kinds.ts";

const ROOT = join(import.meta.dirname, "../..");

const SKILLS = `skills:
  - label: bug
    skill: acme:fix
    for: A fault: something that worked and stopped
    default: true
  - for: "A change to documents only"
    default: false
    label: 'needs docs'
    skill: write-docs
`;

const FULL = `---
runs: 3
exclude-labels: [idea]
settled-files: [a.json]
notes: a: b
${SKILLS}---

Body: text
`;

const linesOf = (block: string): readonly string[] => block.trimEnd().split("\n");

const PARSED: DriveSettings = {
  runs: { value: 3, lines: ["runs: 3"] },
  excludeLabels: { value: ["idea"], lines: ["exclude-labels: [idea]"] },
  settledFiles: { value: ["a.json"], lines: ["settled-files: [a.json]"] },
  skills: {
    value: [
      {
        label: "bug",
        skill: "acme:fix",
        args: "",
        for: "A fault: something that worked and stopped",
        default: true,
      },
      {
        label: "needs docs",
        skill: "write-docs",
        args: "",
        for: "A change to documents only",
        default: false,
      },
    ],
    lines: linesOf(SKILLS),
  },
};

const at = (problem: string): string => `.claude/drive-issues-settings.md: ${problem}`;

const NOTHING_BUT = (problem: string): DriveSettings => ({
  runs: { value: null, lines: [] },
  excludeLabels: { value: [], lines: [] },
  settledFiles: { value: [], lines: [] },
  skills: { problems: [at(problem)], lines: [] },
});

const withBlock = (from: string, to: string): DriveSettings => {
  assert.ok(FULL.includes(from), from);
  return parseSettings(FULL.replace(from, () => to));
};

test("parseSettings gives every key of a good file, with LF and with CRLF line ends", () => {
  assert.deepEqual(parseSettings(FULL), PARSED);
  assert.deepEqual(parseSettings(FULL.replaceAll("\n", "\r\n")), PARSED);
});

test("a missing file, no front matter and no skills are each one problem of skills alone", () => {
  assert.deepEqual(parseSettings(null), NOTHING_BUT("the file is missing"));
  for (const text of ["", "runs: 1\n", "---\nruns: 1\n", FULL.replace("---\n\nBody", "\nBody")]) {
    assert.deepEqual(
      parseSettings(text),
      NOTHING_BUT("no front matter between two --- lines"),
      text,
    );
  }
  assert.deepEqual(parseSettings("---\n---\n"), NOTHING_BUT("there is no skills list"));
  assert.deepEqual(withBlock(SKILLS, ""), {
    ...PARSED,
    skills: { problems: [at("there is no skills list")], lines: [] },
  });
});

test("runs reads a whole number from 1, and is null with no line", () => {
  assert.deepEqual(withBlock("runs: 3", "runs: 12").runs, {
    value: 12,
    lines: ["runs: 12"],
  });
  assert.deepEqual(withBlock("runs: 3\n", "").runs, { value: null, lines: [] });
});

test("runs gives a problem for any other value and for the key given twice, and no other part does", () => {
  for (const [block, problem] of [
    ...[" 0", " -1", " 1.5", " two", ' "2"', "", "\n  2", " 2\n  3"].map(
      (value) => [`runs:${value}`, "runs is not a whole number from 1"] as const,
    ),
    ["runs: 1\nruns: 1", "runs is given twice"],
    ["runs: x\nruns: 1", "runs is given twice"],
  ] as const) {
    assert.deepEqual(
      withBlock("runs: 3", block),
      { ...PARSED, runs: { problems: [at(problem)], lines: block.split("\n") } },
      block,
    );
  }
});

const LISTS = [
  {
    key: "exclude-labels",
    field: "excludeLabels",
    line: "exclude-labels: [idea]",
    holds: "label names, such as [wontfix, idea]",
  },
  {
    key: "settled-files",
    field: "settledFiles",
    line: "settled-files: [a.json]",
    holds: "file paths, such as [package-lock.json, packages/*/version.json]",
  },
] as const;

for (const { key, field, line, holds } of LISTS) {
  test(`${key} reads plain, quoted and empty lists, and is empty with no line`, () => {
    for (const [block, value] of [
      [`${key}: [a, "on hold", 'later']`, ["a", "on hold", "later"]],
      [`${key}: []`, []],
    ] as const) {
      assert.deepEqual(withBlock(line, block)[field], { value, lines: [block] });
    }
    assert.deepEqual(withBlock(`${line}\n`, "")[field], { value: [], lines: [] });
  });

  test(`a ${key} that is not a list or is given twice is a problem of its own part alone`, () => {
    for (const [block, problem] of [
      ...[" a", " [a, [b]]", " [a, ]", ' [a, ""]', "\n  - a"].map(
        (value) => [`${key}:${value}`, `${key} is not a list of ${holds}`] as const,
      ),
      [`${key}: [a]\n${key}: [b]`, `${key} is given twice`],
    ] as const) {
      assert.deepEqual(
        withBlock(line, block),
        { ...PARSED, [field]: { problems: [at(problem)], lines: block.split("\n") } },
        block,
      );
    }
  });
}

test("usableOf gives the three values, or the problems of their parts in order, whatever runs holds", () => {
  const given = (...lines: readonly string[]) =>
    usableOf(parseSettings(["---", ...lines, "---", ""].join("\n")));
  const skills = ["skills:", "  - label: bug", "    skill: acme:fix", "    for: A fault"];
  const good = [
    "exclude-labels: [idea]",
    "settled-files: [a.json]",
    ...skills,
    "    default: true",
  ];
  const usable = {
    excludeLabels: ["idea"],
    settledFiles: ["a.json"],
    skills: [{ label: "bug", skill: "acme:fix", args: "", for: "A fault", default: true }],
  };
  assert.deepEqual(given(...good), { usable });
  assert.deepEqual(given("runs: none", ...good), { usable });
  assert.deepEqual(given("exclude-labels: a"), {
    problems: [
      at("exclude-labels is not a list of label names, such as [wontfix, idea]"),
      at("there is no skills list"),
    ],
  });
});

test("a skills list with its entries at column zero reads the same", () => {
  const block = SKILLS.replaceAll("\n  ", "\n");
  assert.match(block, /^- label: bug$/mu);
  assert.deepEqual(withBlock(SKILLS, block), {
    ...PARSED,
    skills: { ...PARSED.skills, lines: linesOf(block) },
  });
});

const ENTRY = "  - label: bug\n    skill: acme:fix\n    for: Faults\n    default: true\n";

const second = (label: string, more = ""): string =>
  `skills:\n${ENTRY}  - label: ${label}\n    skill: b\n    for: B\n${more}`;

const NOT_A_LABEL = "the label is not 1 to 50 characters with no comma and no double quote";

const RESERVED = "the label is reserved, because drive-issues or a skill it runs uses it";

const MALFORMED: readonly (readonly [string, readonly string[]])[] = [
  [`skills:\n${ENTRY}skills:\n${ENTRY}`, ["skills is given twice"]],
  ["skills: [bug]\n", ["skills has a value on its own line; its entries go on the lines below"]],
  ["skills:\n", ["skills has no entry"]],
  ["skills:\n  # none yet\n", ["skills has no entry"]],
  [
    `skills:\n  label: x\n${ENTRY}`,
    ["skills does not start with an entry, a line that begins with a dash and a space"],
  ],
  [
    `skills:\n${ENTRY}  - label: x\n    for: X\n`,
    ["skills entry 2 (x): skill is missing or empty"],
  ],
  [`skills:\n${ENTRY}  - skill: b\n    for: X\n`, ["skills entry 2: label is missing or empty"]],
  [
    `skills:\n${ENTRY}  - label: x\n    skill: b\n    for: ""\n`,
    ["skills entry 2 (x): for is missing or empty"],
  ],
  [
    second("x", "    fro: X\n"),
    ['skills entry 2 (x): "fro" is not a field; use label, skill, args, for and default'],
  ],
  [second("x", "    skill: c\n"), ["skills entry 2 (x): skill is given twice"]],
  [second("x", "    args: a\n    args: a\n"), ["skills entry 2 (x): args is given twice"]],
  [second("a,b"), [`skills entry 2 (a,b): ${NOT_A_LABEL}`]],
  [second('a"b'), [`skills entry 2 (a"b): ${NOT_A_LABEL}`]],
  [second("x".repeat(51)), [`skills entry 2 (${"x".repeat(51)}): ${NOT_A_LABEL}`]],
  [second("Bug"), ["skills entry 2 (Bug): an entry above has the same label"]],
  [second("Doing"), [`skills entry 2 (Doing): ${RESERVED}`]],
  [second("auto"), [`skills entry 2 (auto): ${RESERVED}`]],
  [second("Auto"), [`skills entry 2 (Auto): ${RESERVED}`]],
  [second("Idea"), ["skills entry 2 (Idea): exclude-labels names the label"]],
  ...["/acme:fix", "acme:fix now", "a:b:c", "a/b"].map(
    (skill) =>
      [
        `skills:\n${ENTRY}  - label: x\n    skill: ${skill}\n    for: X\n`,
        ["skills entry 2 (x): skill is not a skill name, such as acme:fix or fix"],
      ] as const,
  ),
  [second("x", "    default: yes\n"), ["skills entry 2 (x): default is not true or false"]],
  [
    second("x", "    default: true\n"),
    ["skills needs default: true on exactly one entry, and 2 have it"],
  ],
  [
    `skills:\n${ENTRY.replace("    default: true\n", "")}`,
    ["skills needs default: true on exactly one entry, and 0 have it"],
  ],
];

test("each malformed skills list is a problem of skills alone", () => {
  for (const [block, problems] of MALFORMED) {
    assert.deepEqual(
      withBlock(SKILLS, block),
      { ...PARSED, skills: { problems: problems.map(at), lines: linesOf(block) } },
      block,
    );
  }
  assert.ok("value" in withBlock(SKILLS, second("x".repeat(50))).skills);
});

test("args is the text of its field without the quotes around it, and empty with no text or no field", () => {
  for (const [line, args] of [
    ["    args: fast level=high\n", "fast level=high"],
    ['    args: "fast: a, b # c"\n', "fast: a, b # c"],
    ["    args: 'fast'\n", "fast"],
    [`    args: "--note 'a b'"\n`, "--note 'a b'"],
    ["    args:\n", ""],
    ['    args: ""\n', ""],
    ["", ""],
  ] as const) {
    const { skills } = withBlock(SKILLS, second("x", line));
    assert.ok("value" in skills, line);
    assert.deepEqual(
      skills.value.map((entry) => entry.args),
      ["", args],
      line,
    );
  }
});

test("a comment line inside the skills list leaves its entries as they are", () => {
  const first = SKILLS.indexOf("  - for:");
  for (const comment of ["# documents", "# a: b", "  # documents: more", "# one\n\n# two"]) {
    const block = `${SKILLS.slice(0, first)}${comment}\n${SKILLS.slice(first)}`;
    const atTop = SKILLS.replace("skills:\n", `skills:\n${comment}\n`);
    for (const commented of [block, block.replaceAll("\n  - ", "\n- "), atTop]) {
      const lines = commented.split("\n").filter((line) => line !== "");
      assert.deepEqual(
        withBlock(SKILLS, commented),
        { ...PARSED, skills: { ...PARSED.skills, lines } },
        commented,
      );
    }
  }
  assert.deepEqual(withBlock(SKILLS, `${SKILLS}# labels\n`), PARSED);
});

test("exclude-labels that names auto, in any letter case, is a problem of exclude-labels alone", () => {
  for (const line of ["exclude-labels: [auto]", 'exclude-labels: [idea, "AUTO"]']) {
    const settings = withBlock("exclude-labels: [idea]", line);
    const problems = [at("exclude-labels names auto, the label that lets a drive start an issue")];
    assert.deepEqual(settings, { ...PARSED, excludeLabels: { problems, lines: [line] } }, line);
    assert.deepEqual(usableOf(settings), { problems }, line);
  }
});

test("the reserved labels are those the skills of both plugins use", () => {
  assert.deepEqual(
    RESERVED_LABELS.toSorted(),
    [
      ...new Set([
        ...Object.keys(LABELS),
        ...Object.keys(DRIVE_LABELS),
        ...DASHBOARD_LABELS,
        ...HOLD_LABELS,
      ]),
    ].toSorted(),
  );
});

test("this repository's settings file has no problem and runs annetaan:workflow with auto on every issue", () => {
  const settings = parseSettings(readFileSync(join(ROOT, SETTINGS_PATH), "utf8"));
  assert.ok("usable" in usableOf(settings));
  assert.ok("value" in settings.runs);
  assert.ok("value" in settings.skills);
  assert.deepEqual(
    settings.skills.value.map(({ skill, args }) => [skill, args]),
    [["annetaan:workflow", "auto"]],
  );
});

test("this repository's settled-files names exactly the files the merge resolver settles", () => {
  const { settledFiles } = parseSettings(readFileSync(join(ROOT, SETTINGS_PATH), "utf8"));
  assert.ok("value" in settledFiles, JSON.stringify(settledFiles));
  const listed = spawnSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(listed.status, 0, listed.stderr);
  const paths = listed.stdout.split("\0").filter((path) => path !== "");
  const settled = paths.filter((path) => {
    const files = [{ path, kind: "wide" }] as const;
    return conflictingFiles(files, files, settledFiles.value).length === 0;
  });
  assert.ok(settled.length > 0);
  assert.deepEqual(
    settled,
    paths.filter((path) => kindOf(path) !== null),
  );
});
