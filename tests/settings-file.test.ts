import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  DEFAULT_RUNNERS,
  parseSettings,
  RESERVED_LABELS,
  RUNNER_ROLES,
  SETTINGS_PATH,
  type DriveRuns,
  type IssueSettings,
  type Runners,
  type RunSettings,
  type Settings,
} from "../plugins/annetaan/scripts/pure/settings-file.ts";
import { LABELS } from "../plugins/annetaan/scripts/issue.ts";
import { DASHBOARD_LABELS, HOLD_LABELS } from "../plugins/annetaan/scripts/open-issues.ts";
import { conflictingFiles } from "../plugins/annetaan/scripts/pure/deps-graph.ts";
import { kindOf } from "./settled-kinds.ts";

const ROOT = join(import.meta.dirname, "..");

const runOf = (text: string): RunSettings => parseSettings(text).run;

const issuesOf = (text: string | null): IssueSettings => parseSettings(text).issues;

const file = (level: string, evaluated: string, reviewBy: string, runners = ""): string =>
  `---\nlevel: ${level}\n${runners}evaluated: ${evaluated}\nreview-by: ${reviewBy}\n---\n\n# Level\n`;

const DEFAULTS: Runners = {
  "workflow-design": "claude",
  "workflow-design-reviewer": "agy",
  "issue-planner": "agy",
};

const FULL = `---
level: high
runners:
  workflow-design: agy
express: true
decisions: pr
drive-runs: 3
exclude-labels: [idea]
merge-resolver:  bash x.sh${" "}
merge-resolver-files: [a.json]
notes: a: b
  - first

  - second
bare
evaluated: 2026-01-01
review-by: 2026-04-01
---

Body: text
`;

const PARSED: Settings = {
  run: {
    kind: "valid",
    level: "high",
    evaluated: "2026-01-01",
    reviewBy: "2026-04-01",
    runners: { ...DEFAULTS, "workflow-design": "agy" },
    unknownRoles: [],
    express: true,
    decisions: "pr",
  },
  driveRuns: { runs: 3, problem: null, lines: ["drive-runs: 3"] },
  skills: { entries: [], lines: [] },
  issues: { excludeLabels: ["idea"], settledFiles: ["a.json"] },
  mergeResolver: "bash x.sh",
  kept: [
    "drive-runs: 3",
    "exclude-labels: [idea]",
    "merge-resolver:  bash x.sh ",
    "merge-resolver-files: [a.json]",
    "notes: a: b",
    "  - first",
    "  - second",
    "bare",
  ],
};

const EMPTY: Settings = {
  run: { kind: "absent" },
  driveRuns: { runs: null, problem: null, lines: [] },
  skills: { entries: [], lines: [] },
  issues: { excludeLabels: [], settledFiles: [] },
  mergeResolver: null,
  kept: [],
};

const withLine = (from: string, to: string): string => {
  assert.ok(FULL.includes(from), from);
  return FULL.replace(from, to);
};

test("parseSettings gives every part of a good file, an indented line kept with its key and an empty line left out", () => {
  assert.deepEqual(parseSettings(FULL), PARSED);
});

test("parseSettings reads CRLF line ends as LF ones", () => {
  assert.deepEqual(parseSettings(FULL.replaceAll("\n", "\r\n")), PARSED);
});

test("no file is absent, with every other part empty", () => {
  assert.deepEqual(parseSettings(null), EMPTY);
});

test("no front matter between two --- lines is a problem of run and of issues, with every other part empty", () => {
  for (const text of [
    "",
    "level: high\n",
    "---\nlevel: high\n",
    "text\n---\nlevel: high\n---\n",
    FULL.replace("---\n\nBody", "\nBody"),
  ]) {
    assert.deepEqual(
      parseSettings(text),
      {
        ...EMPTY,
        run: { kind: "invalid", why: "no front matter between two --- lines" },
        issues: {
          problems: [".claude/annetaan-settings.md has no front matter between two --- lines"],
        },
      },
      text,
    );
  }
});

test("empty front matter has no level, with every other part empty", () => {
  assert.deepEqual(parseSettings("---\n---\n"), {
    ...EMPTY,
    run: { kind: "invalid", why: "level is not standard or high" },
  });
});

test("a bad level, runners, express, decisions, evaluated or review-by makes run invalid and leaves every other part", () => {
  const dates = "evaluated and review-by are not both dates as YYYY-MM-DD";
  for (const [from, to, why] of [
    ["level: high", "level: low", "level is not standard or high"],
    [
      "workflow-design: agy",
      "workflow-design: x",
      "runner for workflow-design is not agy or claude",
    ],
    ["runners:\n  workflow-design: agy", "runner: agy", "runner is replaced by runners"],
    ["express: true", "express: yes", "express is not true or false"],
    ["decisions: pr", "decisions: no", "decisions is not issue, pr or ask"],
    ["evaluated: 2026-01-01", "evaluated: soon", dates],
    ["review-by: 2026-04-01", "review-by: 2026-02-30", dates],
  ] as const) {
    assert.deepEqual(
      parseSettings(withLine(from, to)),
      { ...PARSED, run: { kind: "invalid", why } },
      to,
    );
  }
});

test("run names the first bad key in the order level, dates, runners, express, decisions", () => {
  const steps = [
    ["decisions: pr", "decisions: no", "decisions is not issue, pr or ask"],
    ["express: true", "express: yes", "express is not true or false"],
    ["runners:", "runners: agy", "runners must be a role mapping"],
    [
      "evaluated: 2026-01-01",
      "evaluated: soon",
      "evaluated and review-by are not both dates as YYYY-MM-DD",
    ],
    ["level: high", "level: low", "level is not standard or high"],
  ] as const;
  steps.reduce((text, [from, to, why]) => {
    const next = text.replace(from, to);
    assert.notEqual(next, text, from);
    assert.deepEqual(runOf(next), { kind: "invalid", why }, to);
    return next;
  }, FULL);
});

test("an unknown runner role leaves run valid with the role named, and every other part", () => {
  assert.ok(PARSED.run.kind === "valid");
  assert.deepEqual(parseSettings(withLine("runners:\n", "runners:\n  workflow-worker: agy\n")), {
    ...PARSED,
    run: { ...PARSED.run, unknownRoles: ["workflow-worker"] },
  });
});

test("a bad drive-runs is a problem of driveRuns alone, and stands in kept as it is", () => {
  assert.deepEqual(parseSettings(withLine("drive-runs: 3", "drive-runs: x")), {
    ...PARSED,
    driveRuns: {
      runs: null,
      problem: ".claude/annetaan-settings.md: drive-runs is not a whole number from 1",
      lines: ["drive-runs: x"],
    },
    kept: ["drive-runs: x", ...PARSED.kept.slice(1)],
  });
});

test("a bad exclude-labels and a bad merge-resolver-files are problems of issues alone, one per key", () => {
  const labels =
    ".claude/annetaan-settings.md: exclude-labels is not a list of label names, such as [wontfix, idea]";
  const files =
    ".claude/annetaan-settings.md: merge-resolver-files is not a list of file paths, such as [package-lock.json, packages/*/version.json]";
  const badLabels = withLine("exclude-labels: [idea]", "exclude-labels: idea");
  const badFiles = withLine("merge-resolver-files: [a.json]", "merge-resolver-files: a.json");
  const both = badLabels.replace("merge-resolver-files: [a.json]", "merge-resolver-files: a.json");
  for (const [text, problems] of [
    [badLabels, [labels]],
    [badFiles, [files]],
    [both, [labels, files]],
  ] as const) {
    const parsed = parseSettings(text);
    assert.deepEqual(parsed, { ...PARSED, issues: { problems }, kept: parsed.kept });
    assert.equal(parsed.kept.length, PARSED.kept.length);
  }
});

test("a key given twice takes the last line in run and mergeResolver", () => {
  assert.ok(PARSED.run.kind === "valid");
  assert.deepEqual(
    runOf(withLine("level: high", "level: standard\nlevel: high\nrunners:\n  issue-planner: x")),
    PARSED.run,
  );
  const twice = withLine("merge-resolver:  bash x.sh ", "merge-resolver: a\nmerge-resolver: b");
  assert.equal(parseSettings(twice).mergeResolver, "b");
});

test("mergeResolver is null with no key or an empty value", () => {
  for (const text of ["---\nlevel: high\n---\n", "---\nmerge-resolver:\n---\n"]) {
    assert.equal(parseSettings(text).mergeResolver, null, text);
  }
});

test("DEFAULT_RUNNERS puts workflow-design on claude and the other two roles on agy", () => {
  assert.deepEqual(DEFAULT_RUNNERS, DEFAULTS);
  assert.deepEqual(Object.keys(DEFAULT_RUNNERS), [...RUNNER_ROLES]);
});

test("run reads the level and the two dates from the front matter", () => {
  assert.deepEqual(runOf(file("high", "2026-01-01", "2026-04-01")), {
    kind: "valid",
    level: "high",
    evaluated: "2026-01-01",
    reviewBy: "2026-04-01",
    runners: DEFAULTS,
    unknownRoles: [],
    express: false,
    decisions: "issue",
  });
});

test("run: express other than true or false makes the file invalid", () => {
  assert.deepEqual(runOf(file("high", "2026-01-01", "2026-04-01", "express: yes\n")), {
    kind: "invalid",
    why: "express is not true or false",
  });
  assert.deepEqual(runOf(file("high", "2026-01-01", "2026-04-01", "express:\n")), {
    kind: "invalid",
    why: "express is not true or false",
  });
});

test("run: decisions other than issue, pr or ask makes the file invalid", () => {
  for (const line of ["decisions: yes\n", "decisions:\n", "decisions: Ask\n", "decisions: PR\n"]) {
    assert.deepEqual(runOf(file("high", "2026-01-01", "2026-04-01", line)), {
      kind: "invalid",
      why: "decisions is not issue, pr or ask",
    });
  }
  for (const value of ["ask", "pr"]) {
    const parsed = runOf(file("high", "2026-01-01", "2026-04-01", `decisions: ${value}\n`));
    assert.equal(parsed.kind === "valid" ? parsed.decisions : parsed, value);
  }
});

test("run reads the runners block and fills the roles it leaves out from the defaults", () => {
  const runnersOf = (text: string): unknown => {
    const parsed = runOf(text);
    return parsed.kind === "valid" ? parsed.runners : parsed;
  };
  assert.deepEqual(
    runnersOf(
      file(
        "high",
        "2026-01-01",
        "2026-04-01",
        "runners:\n  workflow-design: agy\n  workflow-design-reviewer: claude\n  issue-planner: claude\n",
      ),
    ),
    {
      "workflow-design": "agy",
      "workflow-design-reviewer": "claude",
      "issue-planner": "claude",
    },
  );
  assert.deepEqual(
    runnersOf(file("high", "2026-01-01", "2026-04-01", "runners:\n  issue-planner: claude\n")),
    { ...DEFAULTS, "issue-planner": "claude" },
  );
  assert.deepEqual(runnersOf(file("high", "2026-01-01", "2026-04-01", "runners:\n")), DEFAULTS);
  assert.deepEqual(
    runnersOf(
      "---\nlevel: high\nevaluated: 2026-01-01\nrunners:\n\tissue-planner: claude\nreview-by: 2026-04-01\n---\n",
    ),
    { ...DEFAULTS, "issue-planner": "claude" },
  );
});

test("run names what is wrong", () => {
  assert.deepEqual(runOf("level: high\n"), {
    kind: "invalid",
    why: "no front matter between two --- lines",
  });
  assert.deepEqual(runOf(file("low", "2026-01-01", "2026-04-01")), {
    kind: "invalid",
    why: "level is not standard or high",
  });
  assert.deepEqual(runOf(file("high", "2026-02-30", "2026-04-01")), {
    kind: "invalid",
    why: "evaluated and review-by are not both dates as YYYY-MM-DD",
  });
  assert.deepEqual(runOf(file("high", "2026-01-01", "2026-04-01", "runner: claude\n")), {
    kind: "invalid",
    why: "runner is replaced by runners",
  });
  assert.deepEqual(runOf(file("high", "2026-01-01", "2026-04-01", "runner:\n")), {
    kind: "invalid",
    why: "runner is replaced by runners",
  });
  assert.deepEqual(runOf(file("high", "2026-01-01", "2026-04-01", "runners: agy\n")), {
    kind: "invalid",
    why: "runners must be a role mapping",
  });
  assert.deepEqual(
    runOf(file("high", "2026-01-01", "2026-04-01", "runners:\n  issue-planner: codex\n")),
    { kind: "invalid", why: "runner for issue-planner is not agy or claude" },
  );
  assert.deepEqual(
    runOf(file("high", "2026-01-01", "2026-04-01", "runners:\n  issue-planner:\n")),
    { kind: "invalid", why: "runner for issue-planner is not agy or claude" },
  );
  assert.deepEqual(
    runOf(
      file(
        "high",
        "2026-01-01",
        "2026-04-01",
        "runners:\n  issue-planner: agy\n  issue-planner: claude\n",
      ),
    ),
    { kind: "invalid", why: "duplicate runner role: issue-planner" },
  );
});

test("run: an unknown runner role skips its line alone", () => {
  const read = (block: string): unknown =>
    runOf(file("high", "2026-01-01", "2026-04-01", `${block}express: true\ndecisions: pr\n`));
  const kept = {
    kind: "valid",
    level: "high",
    evaluated: "2026-01-01",
    reviewBy: "2026-04-01",
    runners: { ...DEFAULTS, "issue-planner": "claude" },
    unknownRoles: ["workflow-worker"],
    express: true,
    decisions: "pr",
  };
  for (const unknown of [
    "  workflow-worker: agy\n",
    "  workflow-worker: codex\n",
    "  workflow-worker:\n",
    "  workflow-worker: agy\n  workflow-worker: claude\n",
  ]) {
    assert.deepEqual(read(`runners:\n${unknown}  issue-planner: claude\n`), kept, unknown);
    assert.deepEqual(read(`runners:\n  issue-planner: claude\n${unknown}`), kept, unknown);
  }
  assert.deepEqual(read("runners:\n  workflow-worker: agy\n  plan-reviewer: agy\n"), {
    ...kept,
    runners: DEFAULTS,
    unknownRoles: ["workflow-worker", "plan-reviewer"],
  });
  assert.deepEqual(read("runners:\n  workflow-worker: agy\n  issue-planner: codex\n"), {
    kind: "invalid",
    why: "runner for issue-planner is not agy or claude",
  });
});

test("run reads indented lines as runners only under runners:", () => {
  const parsed = runOf(
    "---\nlevel: high\n  issue-planner: claude\nevaluated: 2026-01-01\nreview-by: 2026-04-01\n---\n",
  );
  assert.deepEqual(parsed.kind === "valid" ? parsed.runners : parsed, DEFAULTS);
});

const NOT_A_COUNT = {
  runs: null,
  problem: ".claude/annetaan-settings.md: drive-runs is not a whole number from 1",
};

const GIVEN_TWICE = {
  runs: null,
  problem: ".claude/annetaan-settings.md: drive-runs is given twice",
};

const NO_LINE = { runs: null, problem: null, lines: [] };

const driveRunsOf = (lines: string): DriveRuns =>
  parseSettings(`---\nlevel: standard\n${lines}express: true\n---\n`).driveRuns;

test("driveRuns gives no number and no problem with no file, no front matter or no drive-runs line", () => {
  for (const text of [null, "", "drive-runs: 1\n", "---\ndrive-runs: 1\n"]) {
    assert.deepEqual(parseSettings(text).driveRuns, NO_LINE, String(text));
  }
  assert.deepEqual(driveRunsOf(""), NO_LINE);
});

test("driveRuns reads a whole number from 1", () => {
  assert.deepEqual(driveRunsOf("drive-runs: 1\n"), {
    runs: 1,
    problem: null,
    lines: ["drive-runs: 1"],
  });
  assert.deepEqual(driveRunsOf("drive-runs: 12\n"), {
    runs: 12,
    problem: null,
    lines: ["drive-runs: 12"],
  });
});

test("driveRuns gives a problem for any other value and for the key given twice", () => {
  for (const value of [" 0", " -1", " 1.5", " two", ' "2"', "", "\n  2", " 2\n  3"]) {
    assert.deepEqual(
      driveRunsOf(`drive-runs:${value}\n`),
      { ...NOT_A_COUNT, lines: `drive-runs:${value}`.split("\n") },
      value,
    );
  }
  assert.deepEqual(driveRunsOf("drive-runs: 1\ndrive-runs: 1\n"), {
    ...GIVEN_TWICE,
    lines: ["drive-runs: 1", "drive-runs: 1"],
  });
  assert.deepEqual(driveRunsOf("drive-runs: x\ndrive-runs: 1\n"), {
    ...GIVEN_TWICE,
    lines: ["drive-runs: x", "drive-runs: 1"],
  });
});

test("driveRuns gives lines verbatim and in file order, with other keys between them left out", () => {
  assert.deepEqual(driveRunsOf("drive-runs:   3\n  - a\nnotes: b\n  - c\ndrive-runs: 1\n").lines, [
    "drive-runs:   3",
    "  - a",
    "drive-runs: 1",
  ]);
});

const SETTINGS = `---
level: standard
runners:
  workflow-design: claude
  issue-planner: agy
express: true
merge-resolver: plugins/annetaan/scripts/ts.sh tests/merge-resolve.ts
merge-resolver-files: [plugins/*/.claude-plugin/plugin.json, package-lock.json]
exclude-labels: [wontfix, idea]
evaluated: 2026-12-07
review-by: 2027-03-07
---

## Why this level
`;

const NO_LISTS = { excludeLabels: [], settledFiles: [] };

const KEYS = [
  { key: "exclude-labels", field: "excludeLabels" },
  { key: "merge-resolver-files", field: "settledFiles" },
] as const;

test("issues: both keys beside the keys of other readers give their lists", () => {
  assert.deepEqual(issuesOf(SETTINGS), {
    excludeLabels: ["wontfix", "idea"],
    settledFiles: ["plugins/*/.claude-plugin/plugin.json", "package-lock.json"],
  });
});

test("issues: no file gives empty lists", () => {
  assert.deepEqual(issuesOf(null), NO_LISTS);
});

test("issues: front matter with neither key gives empty lists", () => {
  assert.deepEqual(issuesOf("---\n---\n\nNotes for people.\n"), NO_LISTS);
  assert.deepEqual(
    issuesOf("---\nlevel: high\nexpress: true\nmerge-resolver: bash x.sh\n---\n"),
    NO_LISTS,
  );
});

for (const { key, field } of KEYS) {
  test(`issues: ${key} reads plain, quoted and empty lists, and leaves the other list empty`, () => {
    assert.deepEqual(issuesOf(`---\n${key}: [a, "on hold", 'later']\n---\n`), {
      ...NO_LISTS,
      [field]: ["a", "on hold", "later"],
    });
    assert.deepEqual(issuesOf(`---\r\n${key}: []\r\n---\r\n`), NO_LISTS);
  });

  test(`issues: no front matter, a value of ${key} that is not a list, an empty item, an indented list or the key given twice gives one problem naming the settings file`, () => {
    for (const text of [
      `${key}: [a]\n`,
      `---\n${key}: [a]\n`,
      `---\n${key}: a\n---\n`,
      `---\n${key}: [a, [b]]\n---\n`,
      `---\n${key}: [a, ]\n---\n`,
      `---\n${key}: [a, ""]\n---\n`,
      `---\n${key}:\n  - a\n---\n`,
      `---\n${key}: [a]\n${key}: [b]\n---\n`,
    ]) {
      const parsed = issuesOf(text);
      assert.ok("problems" in parsed, text);
      assert.equal(parsed.problems.length, 1, text);
      assert.match(parsed.problems[0] ?? "", /^\.claude\/annetaan-settings\.md[: ]/u, text);
    }
  });
}

test("issues: a problem in each key gives both problems", () => {
  assert.deepEqual(
    issuesOf(
      "---\nexclude-labels: idea\nmerge-resolver-files: [a]\nmerge-resolver-files: [b]\n---\n",
    ),
    {
      problems: [
        ".claude/annetaan-settings.md: exclude-labels is not a list of label names, such as [wontfix, idea]",
        ".claude/annetaan-settings.md: merge-resolver-files is given twice",
      ],
    },
  );
  assert.deepEqual(issuesOf("---\nmerge-resolver-files: a.json\n---\n"), {
    problems: [
      ".claude/annetaan-settings.md: merge-resolver-files is not a list of file paths, such as [package-lock.json, packages/*/version.json]",
    ],
  });
});

test("issues: a bad drive-runs is no problem here, because only a new drive reads the key", () => {
  assert.deepEqual(issuesOf("---\nexclude-labels: [idea]\ndrive-runs: x\n---\n"), {
    excludeLabels: ["idea"],
    settledFiles: [],
  });
});

test("this repository's settings file names its merge resolver and stays valid", () => {
  const text = readFileSync(join(ROOT, SETTINGS_PATH), "utf8");
  const { run, mergeResolver } = parseSettings(text);
  assert.equal(mergeResolver, "plugins/annetaan/scripts/ts.sh tests/merge-resolve.ts");
  assert.ok(run.kind === "valid", JSON.stringify(run));
  assert.deepEqual([run.level, run.express], ["standard", true]);
});

test("this repository's merge-resolver-files names exactly the files the merge resolver settles", () => {
  const settings = issuesOf(readFileSync(join(ROOT, SETTINGS_PATH), "utf8"));
  assert.ok("settledFiles" in settings, JSON.stringify(settings));
  const listed = spawnSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(listed.status, 0, listed.stderr);
  const paths = listed.stdout.split("\0").filter((path) => path !== "");
  const settled = paths.filter((path) => {
    const files = [{ path, kind: "wide" }] as const;
    return conflictingFiles(files, files, settings.settledFiles).length === 0;
  });
  assert.ok(settled.length > 0);
  assert.deepEqual(
    settled,
    paths.filter((path) => kindOf(path) !== null),
  );
});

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

const keptWith = (lines: readonly string[]): readonly string[] => [
  ...PARSED.kept.slice(0, 1),
  ...lines,
  ...PARSED.kept.slice(1),
];

const withSkills = (block: string): Settings =>
  parseSettings(withLine("exclude-labels: [idea]\n", `${block}exclude-labels: [idea]\n`));

test("a good skills list gives its entries and lines", () => {
  const entries = [
    {
      label: "bug",
      skill: "acme:fix",
      for: "A fault: something that worked and stopped",
      default: true,
    },
    {
      label: "needs docs",
      skill: "write-docs",
      for: "A change to documents only",
      default: false,
    },
  ];
  const atColumnZero = SKILLS.replaceAll("\n  ", "\n");
  assert.match(atColumnZero, /^- label: bug$/mu);
  for (const block of [SKILLS, atColumnZero]) {
    const lines = block.trimEnd().split("\n");
    assert.deepEqual(withSkills(block), {
      ...PARSED,
      skills: { entries, lines },
      kept: keptWith(lines),
    });
  }
});

const ENTRY = "  - label: bug\n    skill: acme:fix\n    for: Faults\n    default: true\n";

const second = (label: string, more = ""): string =>
  `skills:\n${ENTRY}  - label: ${label}\n    skill: b\n    for: B\n${more}`;

const NOT_A_LABEL = "the label is not 1 to 50 characters with no comma and no double quote";

const RESERVED = "the label is reserved, because the skills of annetaan use it";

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
    ['skills entry 2 (x): "fro" is not a field; use label, skill, for and default'],
  ],
  [second("x", "    skill: c\n"), ["skills entry 2 (x): skill is given twice"]],
  [second("a,b"), [`skills entry 2 (a,b): ${NOT_A_LABEL}`]],
  [second('a"b'), [`skills entry 2 (a"b): ${NOT_A_LABEL}`]],
  [second("x".repeat(51)), [`skills entry 2 (${"x".repeat(51)}): ${NOT_A_LABEL}`]],
  [second("Bug"), ["skills entry 2 (Bug): an entry above has the same label"]],
  [second("Doing"), [`skills entry 2 (Doing): ${RESERVED}`]],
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

test("each malformed skills list is a problem of skills alone, and stands in kept as it is", () => {
  for (const [block, problems] of MALFORMED) {
    const lines = block.trimEnd().split("\n");
    assert.deepEqual(
      withSkills(block),
      {
        ...PARSED,
        skills: {
          problems: problems.map((problem) => `.claude/annetaan-settings.md: ${problem}`),
          lines,
        },
        kept: keptWith(lines),
      },
      block,
    );
  }
  assert.ok("entries" in withSkills(second("x".repeat(50))).skills);
});

test("the reserved labels are those the skills use", () => {
  assert.deepEqual(
    RESERVED_LABELS.toSorted(),
    [...new Set([...Object.keys(LABELS), ...DASHBOARD_LABELS, ...HOLD_LABELS])].toSorted(),
  );
});

test("a comment line inside a block leaves the lines below it in the block", () => {
  const plain = withSkills(SKILLS).skills;
  assert.ok("entries" in plain);
  const first = SKILLS.indexOf("  - for:");
  for (const comment of ["# documents", "# a: b", "  # documents: more", "# one\n\n# two"]) {
    const block = `${SKILLS.slice(0, first)}${comment}\n${SKILLS.slice(first)}`;
    const atTop = SKILLS.replace("skills:\n", `skills:\n${comment}\n`);
    for (const commented of [block, block.replaceAll("\n  - ", "\n- "), atTop]) {
      const lines = commented.split("\n").filter((line) => line !== "");
      assert.deepEqual(
        withSkills(commented),
        {
          ...PARSED,
          skills: { entries: plain.entries, lines },
          kept: keptWith(lines),
        },
        commented,
      );
    }
    assert.deepEqual(
      parseSettings(withLine("  workflow-design: agy\n", `${comment}\n  workflow-design: agy\n`)),
      PARSED,
      comment,
    );
  }
});

test("a comment line above a key stays a line of its own in kept", () => {
  assert.deepEqual(parseSettings(withLine("drive-runs: 3\n", "drive-runs: 3\n# labels\n")), {
    ...PARSED,
    kept: keptWith(["# labels"]),
  });
  const parsed = withSkills(`${SKILLS}# labels\n`);
  assert.deepEqual(parsed.skills, withSkills(SKILLS).skills);
  assert.deepEqual(parsed.kept, keptWith([...SKILLS.trimEnd().split("\n"), "# labels"]));
  assert.deepEqual(parseSettings("---\n# top\n  a: b\nnotes: c\n---\n").kept, [
    "# top",
    "  a: b",
    "notes: c",
  ]);
});
