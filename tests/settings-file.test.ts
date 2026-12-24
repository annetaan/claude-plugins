import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_RUNNERS,
  parseSettings,
  RUNNER_ROLES,
  SETTINGS_PATH,
  type Runners,
  type RunSettings,
  type Settings,
} from "../plugins/annetaan/scripts/pure/settings-file.ts";

const ROOT = join(import.meta.dirname, "..");

const runOf = (text: string): RunSettings => parseSettings(text).run;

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

test("no front matter between two --- lines is a problem of run, with every other part empty", () => {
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

test("the keys of the drive-issues plugin stand in kept as they are, good or bad", () => {
  const blocks = [
    "drive-runs: x",
    "drive-runs: 1\ndrive-runs: 2",
    "exclude-labels: idea",
    "merge-resolver-files: a.json",
    "skills:\n  - label: bug\n    skill: acme:fix",
  ];
  for (const block of blocks) {
    assert.deepEqual(
      parseSettings(withLine("drive-runs: 3", block)),
      { ...PARSED, kept: [...block.split("\n"), ...PARSED.kept.slice(1)] },
      block,
    );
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

test("this repository's settings file names its merge resolver and stays valid", () => {
  const text = readFileSync(join(ROOT, SETTINGS_PATH), "utf8");
  const { run, mergeResolver } = parseSettings(text);
  assert.equal(mergeResolver, "plugins/annetaan/scripts/ts.sh tests/merge-resolve.ts");
  assert.ok(run.kind === "valid", JSON.stringify(run));
  assert.deepEqual([run.level, run.express], ["standard", true]);
});

const keptWith = (lines: readonly string[]): readonly string[] => [
  ...PARSED.kept.slice(0, 1),
  ...lines,
  ...PARSED.kept.slice(1),
];

test("a comment line inside a block leaves the lines below it in the block", () => {
  const block = "labels:\n  - a: b\n  - c: d\n";
  for (const comment of ["# documents", "# a: b", "  # documents: more"]) {
    const commented = block.replace("  - c", `${comment}\n  - c`);
    assert.deepEqual(
      parseSettings(withLine("exclude-labels: [idea]\n", `${commented}exclude-labels: [idea]\n`)),
      { ...PARSED, kept: keptWith(commented.trimEnd().split("\n")) },
      comment,
    );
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
  assert.deepEqual(parseSettings("---\n# top\n  a: b\nnotes: c\n---\n").kept, [
    "# top",
    "  a: b",
    "notes: c",
  ]);
});
