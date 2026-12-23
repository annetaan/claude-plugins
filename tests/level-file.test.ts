import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_RUNNERS,
  historyGroups,
  parseDriveRuns,
  runIssues,
  parseLevelFile,
  RUNNER_ROLES,
  perRun,
  showFields,
  withFallback,
  type MergedPr,
} from "../plugins/annetaan/scripts/pure/level-file.ts";
import type { PrSignal } from "../plugins/annetaan/scripts/pure/reverts.ts";

const file = (level: string, evaluated: string, reviewBy: string, runners = ""): string =>
  `---\nlevel: ${level}\n${runners}evaluated: ${evaluated}\nreview-by: ${reviewBy}\n---\n\n# Level\n`;

const DEFAULTS = {
  "workflow-design": "claude",
  "workflow-design-reviewer": "agy",
  "issue-planner": "agy",
};

test("DEFAULT_RUNNERS puts workflow-design on claude and the other two roles on agy", () => {
  assert.deepEqual(DEFAULT_RUNNERS, DEFAULTS);
  assert.deepEqual(Object.keys(DEFAULT_RUNNERS), [...RUNNER_ROLES]);
});

test("parseLevelFile reads the level and the two dates from the front matter", () => {
  assert.deepEqual(parseLevelFile(file("high", "2026-01-01", "2026-04-01")), {
    invalid: null,
    level: "high",
    evaluated: "2026-01-01",
    reviewBy: "2026-04-01",
    runners: DEFAULTS,
    unknownRoles: [],
    express: false,
    decisions: "issue",
  });
});

test("parse: express other than true or false makes the file invalid", () => {
  assert.deepEqual(parseLevelFile(file("high", "2026-01-01", "2026-04-01", "express: yes\n")), {
    invalid: "express is not true or false",
  });
  assert.deepEqual(parseLevelFile(file("high", "2026-01-01", "2026-04-01", "express:\n")), {
    invalid: "express is not true or false",
  });
});

test("show: express true in the front matter prints express true", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01", "express: true\n"),
  };
  assert.equal(showFields(read, null, "2026-02-01")["express"], true);
  assert.equal(showFields(read, "standard", "2026-02-01")["express"], true);
});

test("show: no express key prints express false", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01"),
  };
  assert.equal(showFields(read, null, "2026-02-01")["express"], false);
  assert.equal(showFields({ problem: "offline" }, null, "2026-02-01")["express"], false);
  const invalid = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01", "express: on\n"),
  };
  assert.equal(showFields(invalid, null, "2026-02-01")["express"], false);
});

test("parse: decisions other than issue, pr or ask makes the file invalid", () => {
  for (const line of ["decisions: yes\n", "decisions:\n", "decisions: Ask\n", "decisions: PR\n"]) {
    assert.deepEqual(parseLevelFile(file("high", "2026-01-01", "2026-04-01", line)), {
      invalid: "decisions is not issue, pr or ask",
    });
  }
  for (const value of ["ask", "pr"]) {
    const parsed = parseLevelFile(
      file("high", "2026-01-01", "2026-04-01", `decisions: ${value}\n`),
    );
    assert.equal(parsed.invalid === null ? parsed.decisions : parsed.invalid, value);
  }
});

test("show: decisions pr with express: true prints decisions pr and express true", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01", "express: true\ndecisions: pr\n"),
  };
  const shown = showFields(read, null, "2026-02-01");
  assert.equal(shown["decisions"], "pr");
  assert.equal(shown["express"], true);
  assert.equal(shown["warning"], null);
  const off = { ...read, text: file("high", "2026-01-01", "2026-04-01", "decisions: pr\n") };
  assert.equal(showFields(off, null, "2026-02-01")["express"], false);
});

test("show: no decisions line prints decisions issue", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01", "express: true\n"),
  };
  assert.equal(showFields(read, null, "2026-02-01")["decisions"], "issue");
  assert.equal(showFields({ problem: "offline" }, null, "2026-02-01")["decisions"], "issue");
  const invalid = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01", "decisions: no\n"),
  };
  assert.equal(showFields(invalid, null, "2026-02-01")["decisions"], "issue");
  assert.match(
    String(showFields(invalid, null, "2026-02-01")["warning"]),
    /decisions is not issue, pr or ask; ignored$/u,
  );
});

test("show: decisions ask prints decisions ask and express false even with express: true", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01", "express: true\ndecisions: ask\n"),
  };
  const shown = showFields(read, null, "2026-02-01");
  assert.equal(shown["decisions"], "ask");
  assert.equal(shown["express"], false);
  assert.equal(shown["level"], "high");
  assert.equal(shown["warning"], null);
});

test("parseLevelFile reads the runners block and fills the roles it leaves out from the defaults", () => {
  const runnersOf = (text: string): unknown => {
    const parsed = parseLevelFile(text);
    return parsed.invalid === null ? parsed.runners : parsed.invalid;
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

test("parseLevelFile names what is wrong", () => {
  assert.deepEqual(parseLevelFile("level: high\n"), {
    invalid: "no front matter between two --- lines",
  });
  assert.deepEqual(parseLevelFile(file("low", "2026-01-01", "2026-04-01")), {
    invalid: "level is not standard or high",
  });
  assert.deepEqual(parseLevelFile(file("high", "2026-02-30", "2026-04-01")), {
    invalid: "evaluated and review-by are not both dates as YYYY-MM-DD",
  });
  assert.deepEqual(parseLevelFile(file("high", "2026-01-01", "2026-04-01", "runner: claude\n")), {
    invalid: "runner is replaced by runners",
  });
  assert.deepEqual(parseLevelFile(file("high", "2026-01-01", "2026-04-01", "runner:\n")), {
    invalid: "runner is replaced by runners",
  });
  assert.deepEqual(parseLevelFile(file("high", "2026-01-01", "2026-04-01", "runners: agy\n")), {
    invalid: "runners must be a role mapping",
  });
  assert.deepEqual(
    parseLevelFile(file("high", "2026-01-01", "2026-04-01", "runners:\n  issue-planner: codex\n")),
    { invalid: "runner for issue-planner is not agy or claude" },
  );
  assert.deepEqual(
    parseLevelFile(file("high", "2026-01-01", "2026-04-01", "runners:\n  issue-planner:\n")),
    { invalid: "runner for issue-planner is not agy or claude" },
  );
  assert.deepEqual(
    parseLevelFile(
      file(
        "high",
        "2026-01-01",
        "2026-04-01",
        "runners:\n  issue-planner: agy\n  issue-planner: claude\n",
      ),
    ),
    { invalid: "duplicate runner role: issue-planner" },
  );
});

test("parseLevelFile: an unknown runner role skips its line alone", () => {
  const read = (block: string): unknown =>
    parseLevelFile(
      file("high", "2026-01-01", "2026-04-01", `${block}express: true\ndecisions: pr\n`),
    );
  const kept = {
    invalid: null,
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
    invalid: "runner for issue-planner is not agy or claude",
  });
});

test("parseLevelFile reads indented lines as runners only under runners:", () => {
  const parsed = parseLevelFile(
    "---\nlevel: high\n  issue-planner: claude\nevaluated: 2026-01-01\nreview-by: 2026-04-01\n---\n",
  );
  assert.deepEqual(parsed.invalid === null ? parsed.runners : parsed.invalid, DEFAULTS);
});

test("showFields warns when review-by has passed and an override wins", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01"),
  };
  const late = showFields(read, null, "2026-05-01");
  assert.equal(late["level"], "high");
  assert.equal(late["source"], "file");
  assert.match(String(late["warning"]), /review-by 2026-04-01 has passed/);
  const overridden = showFields(read, "standard", "2026-02-01");
  assert.equal(overridden["source"], "override");
  assert.equal(overridden["warning"], null);
  assert.deepEqual(overridden["seats"], { a: { model: "opus", effort: "high", fallback: null } });
});

test("showFields warns of an unknown runner role and a passed review-by together", () => {
  const read = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01", "runners:\n  workflow-worker: agy\n"),
  };
  assert.equal(
    showFields(read, null, "2026-05-01")["warning"],
    "origin/main:.claude/annetaan-settings.md: unknown runner role: workflow-worker; use workflow-design, workflow-design-reviewer or issue-planner; review-by 2026-04-01 has passed; /annetaan:settings re-evaluates it",
  );
});

test("showFields gives line from the level and source it settles, override included", () => {
  const today = "2026-02-01";
  const high = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01"),
  };
  assert.equal(
    showFields({ problem: null, ref: "origin/main", text: null }, null, today)["line"],
    "level standard (default)",
  );
  assert.equal(showFields(high, null, today)["line"], "level high (file)");
  assert.equal(showFields(high, "standard", today)["line"], "level standard (override)");
  assert.equal(
    showFields({ problem: "origin names no default branch" }, null, today)["line"],
    "level standard (default)",
  );
});

test("showFields gives the file's runners, and the defaults when there is no file, the file is ignored or the branch cannot be read", () => {
  const today = "2026-02-01";
  const block = "runners:\n  workflow-design: agy\n  issue-planner: claude\n";
  const given = { ...DEFAULTS, "workflow-design": "agy", "issue-planner": "claude" };
  const read = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01", block),
  };
  assert.deepEqual(showFields(read, null, today)["runners"], given);
  assert.deepEqual(showFields(read, "standard", today)["runners"], given);
  assert.equal(Object.hasOwn(showFields(read, null, today), "runner"), false);
  assert.deepEqual(
    showFields({ problem: null, ref: "origin/main", text: null }, null, today)["runners"],
    DEFAULTS,
  );
  const ignored = {
    problem: null,
    ref: "origin/main",
    text: file("low", "2026-01-01", "2026-04-01", block),
  };
  assert.deepEqual(showFields(ignored, null, today)["runners"], DEFAULTS);
  const legacy = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01", "runner: claude\n"),
  };
  const shown = showFields(legacy, null, today);
  assert.deepEqual(shown["runners"], DEFAULTS);
  assert.equal(shown["level"], "standard");
  assert.equal(
    shown["warning"],
    "origin/main:.claude/annetaan-settings.md: runner is replaced by runners; ignored",
  );
  assert.deepEqual(
    showFields({ problem: "origin names no default branch" }, null, today)["runners"],
    DEFAULTS,
  );
});

const SHARED = `---
exclude-labels: [wontfix, idea]
level: high
runners:
  workflow-design: agy
express: true
merge-resolver: bash scripts/resolve.sh
decisions: issue
notes: kept
  - first
  - second
evaluated: 2026-01-01
review-by: 2026-04-01
---

Body.
`;

test("showFields gives kept, the lines of every key the settings skill does not own, verbatim and in file order", () => {
  const today = "2026-02-01";
  const read = { problem: null, ref: "origin/main", text: SHARED };
  const shown = showFields(read, null, today);
  assert.deepEqual(shown["kept"], [
    "exclude-labels: [wontfix, idea]",
    "merge-resolver: bash scripts/resolve.sh",
    "notes: kept",
    "  - first",
    "  - second",
  ]);
  assert.deepEqual([shown["level"], shown["express"], shown["warning"]], ["high", true, null]);
  const parsed = parseLevelFile(SHARED);
  assert.equal(parsed.invalid, null);
  const legacy = {
    problem: null,
    ref: "origin/main",
    text: SHARED.replace("runners:\n  workflow-design: agy\n", "runner: claude\n"),
  };
  const ignored = showFields(legacy, null, today);
  assert.match(String(ignored["warning"]), /runner is replaced by runners; ignored$/u);
  assert.deepEqual(ignored["kept"], shown["kept"]);
});

test("showFields gives kept [] with no file, no front matter or an unreadable branch", () => {
  const today = "2026-02-01";
  assert.deepEqual(
    showFields({ problem: null, ref: "origin/main", text: null }, null, today)["kept"],
    [],
  );
  assert.deepEqual(
    showFields({ problem: null, ref: "origin/main", text: "exclude-labels: [a]\n" }, null, today)[
      "kept"
    ],
    [],
  );
  assert.deepEqual(showFields({ problem: "offline" }, null, today)["kept"], []);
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

const driveRunsOf = (lines: string): ReturnType<typeof parseDriveRuns> =>
  parseDriveRuns(`---\nlevel: standard\n${lines}express: true\n---\n`);

test("parseDriveRuns gives no number and no problem with no file, no front matter or no drive-runs line", () => {
  for (const text of [null, "", "drive-runs: 1\n", "---\ndrive-runs: 1\n"]) {
    assert.deepEqual(parseDriveRuns(text), NO_LINE, String(text));
  }
  assert.deepEqual(driveRunsOf(""), NO_LINE);
});

test("parseDriveRuns reads a whole number from 1", () => {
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

test("parseDriveRuns gives a problem for any other value and for the key given twice", () => {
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

test("parseDriveRuns gives lines verbatim and in file order, with other keys between them left out", () => {
  assert.deepEqual(driveRunsOf("drive-runs:   3\n  - a\nnotes: b\n  - c\ndrive-runs: 1\n").lines, [
    "drive-runs:   3",
    "  - a",
    "drive-runs: 1",
  ]);
});

test("showFields gives driveRuns, and a bad value changes no other field", () => {
  const shown = (level: string, line: string) =>
    showFields(
      {
        problem: null,
        ref: "origin/main",
        text: file(level, "2026-01-01", "2026-04-01", `express: true\n${line}`),
      },
      null,
      "2026-02-01",
    );
  const good = shown("high", "drive-runs: 1\n");
  assert.deepEqual(good.driveRuns, { runs: 1, problem: null, lines: ["drive-runs: 1"] });
  assert.deepEqual(good.kept, []);
  assert.deepEqual([good.warning, good.express, good.level], [null, true, "high"]);
  const bad = shown("high", "drive-runs: x\n");
  assert.deepEqual(bad, { ...good, driveRuns: { ...NOT_A_COUNT, lines: ["drive-runs: x"] } });
  const ignored = shown("low", "drive-runs: 4\n");
  assert.match(String(ignored.warning), /; ignored$/u);
  assert.deepEqual(ignored.driveRuns, { runs: 4, problem: null, lines: ["drive-runs: 4"] });
  assert.deepEqual(ignored.kept, []);
  assert.deepEqual(showFields({ problem: "offline" }, null, "2026-02-01").driveRuns, NO_LINE);
});

test("withFallback gives opus at the same effort for fable and null for any other model", () => {
  assert.deepEqual(withFallback("fable", "medium"), {
    model: "fable",
    effort: "medium",
    fallback: { model: "opus", effort: "medium" },
  });
  assert.deepEqual(withFallback("fable", "high").fallback, { model: "opus", effort: "high" });
  assert.equal(withFallback("opus", "high").fallback, null);
  assert.equal(withFallback("sonnet", "low").fallback, null);
});

test("perRun rounds half to even on the binary value, as Python's round does", () => {
  assert.equal(perRun(1, 8), 0.12);
  assert.equal(perRun(3, 8), 0.38);
  assert.equal(perRun(1, 3), 0.33);
  assert.equal(perRun(2, 1), 2);
  assert.equal(perRun(1, 0), null);
});

const record = (
  level: string,
  source: string,
  rounds: number,
  findings: number,
  designRunner = "claude",
  tasks = 1,
) =>
  `Level: ${level} (${source}) · design ${designRunner} · tasks ${tasks} · rounds ${rounds} · findings ${findings}`;

const merged = (number: number, mergedAt: string, body: string): MergedPr => ({
  number,
  url: `u${number}`,
  title: `pr ${number}`,
  body,
  mergedAt,
  mergeCommit: null,
  headRefName: `feat/${number}`,
  labels: [],
});

const signal = (
  reverted: boolean,
  fixWithin14d: boolean,
  laterFixes: PrSignal["laterFixes"] = [],
): PrSignal => ({
  reverted,
  revertedBy: reverted ? 99 : null,
  fixWithin14d,
  fixedBy: fixWithin14d ? 98 : null,
  laterFixes,
});

test("historyGroups keeps the last Level: line of each pull request and groups by level and source", () => {
  const history = historyGroups([
    merged(3, "2026-01-03T00:00:00Z", `${record("high", "file", 3, 2)}\r\n`),
    merged(
      1,
      "2026-01-01T00:00:00Z",
      `${record("standard", "default", 9, 9)}\n${record("standard", "file", 3, 1)}`,
    ),
    merged(2, "2026-01-02T00:00:00Z", `Level: odd\n${record("standard", "file", 2, 0)}`),
    merged(4, "2026-01-04T00:00:00Z", "no record"),
    merged(5, "2026-01-05T00:00:00Z", "Level: standard (file) · rounds 1 · findings 0"),
    merged(
      6,
      "2026-01-06T00:00:00Z",
      "Level: standard (file) · design claude · rounds 1 · findings 0",
    ),
  ]);
  assert.deepEqual(
    history.runs.map((r) => r.pr),
    [1, 2, 3],
  );
  assert.deepEqual(history.unread, [
    { pr: 2, line: "Level: odd" },
    { pr: 5, line: "Level: standard (file) · rounds 1 · findings 0" },
    { pr: 6, line: "Level: standard (file) · design claude · rounds 1 · findings 0" },
  ]);
  const note = (n: number): string =>
    `only ${n} run${n === 1 ? "" : "s"}; ten runs is not enough to compare two designs`;
  assert.deepEqual(history.groups, [
    {
      level: "standard",
      source: "file",
      runs: 2,
      tasks: 2,
      rounds: 5,
      findings: 1,
      reverted: 0,
      fixWithin14d: 0,
      sendBacks: 3,
      sendBacksPerRun: 1.5,
      findingsPerRun: 0.5,
      revertRate: 0,
      fixRate: 0,
      sampleNote: note(2),
    },
    {
      level: "high",
      source: "file",
      runs: 1,
      tasks: 1,
      rounds: 3,
      findings: 2,
      reverted: 0,
      fixWithin14d: 0,
      sendBacks: 2,
      sendBacksPerRun: 2,
      findingsPerRun: 2,
      revertRate: 0,
      fixRate: 0,
      sampleNote: note(1),
    },
  ]);
  assert.deepEqual(history.phases, []);
});

test("historyGroups counts sendBacks as rounds - tasks over a group whose runs have several tasks", () => {
  const history = historyGroups([
    merged(1, "2026-01-01T00:00:00Z", record("standard", "file", 3, 2, "claude", 3)),
    merged(2, "2026-01-02T00:00:00Z", record("standard", "file", 5, 4, "agy", 2)),
  ]);
  assert.deepEqual(
    history.runs.map((r) => [r.pr, r.tasks, r.rounds, r.findings]),
    [
      [1, 3, 3, 2],
      [2, 2, 5, 4],
    ],
  );
  const [group] = history.groups;
  assert.deepEqual(
    [group?.runs, group?.tasks, group?.rounds, group?.sendBacks, group?.sendBacksPerRun],
    [2, 5, 8, 3, 1.5],
  );
});

test("historyGroups puts the revert and 14-day fix signals on runs, groups and reverts", () => {
  const prs = [
    merged(1, "2026-01-01T00:00:00Z", record("standard", "file", 1, 0)),
    merged(2, "2026-01-02T00:00:00Z", record("standard", "file", 2, 1)),
    merged(3, "2026-01-03T00:00:00Z", record("standard", "file", 1, 0)),
    merged(4, "2026-01-04T00:00:00Z", record("high", "file", 1, 0)),
    merged(5, "2026-01-05T00:00:00Z", "no record, reverted"),
  ];
  const signals = new Map([
    [1, signal(true, false)],
    [2, signal(false, true)],
    [3, signal(false, false)],
    [4, signal(false, true)],
    [5, signal(true, false)],
  ]);
  const history = historyGroups(prs, signals);
  assert.deepEqual(
    history.runs.map((r) => [r.pr, r.reverted, r.fixWithin14d]),
    [
      [1, true, false],
      [2, false, true],
      [3, false, false],
      [4, false, true],
    ],
  );
  assert.deepEqual(
    history.groups.map((g) => [g.level, g.reverted, g.revertRate, g.fixWithin14d, g.fixRate]),
    [
      ["standard", 1, 0.33, 1, 0.33],
      ["high", 0, 0, 1, 1],
    ],
  );
  assert.deepEqual(history.reverts, {
    prs: 5,
    reverted: 2,
    revertRate: 0.4,
    fixWithin14d: 2,
    fixRate: 0.4,
    sampleNote: "only 5 runs; ten runs is not enough to compare two designs",
  });
});

test("historyGroups drops the sample-size note above ten pull requests and with no signals counts none", () => {
  const prs = Array.from({ length: 11 }, (_, i) =>
    merged(
      i + 1,
      `2026-01-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
      record("high", "file", 1, 0),
    ),
  );
  const history = historyGroups(prs);
  assert.equal(history.groups[0]?.sampleNote, null);
  assert.equal(history.groups[0]?.revertRate, 0);
  assert.deepEqual(history.reverts, {
    prs: 11,
    reverted: 0,
    revertRate: 0,
    fixWithin14d: 0,
    fixRate: 0,
    sampleNote: null,
  });
  assert.equal(historyGroups([]).reverts.revertRate, null);
});

test("historyGroups reads Phase: lines into runs and phases, a pull request without a Level: line included", () => {
  const history = historyGroups([
    merged(
      1,
      "2026-01-01T00:00:00Z",
      [
        "body",
        "Phase: design 2026-01-01T00:00:00Z..2026-01-01T00:10:00Z",
        "Phase: task-1 2026-01-01T00:10:00Z..2026-01-01T00:40:00Z",
        "Phase: task-1-round-1 2026-01-01T00:40:00Z..2026-01-01T00:50:00Z",
        record("standard", "file", 1, 0),
      ].join("\n"),
    ),
    merged(
      2,
      "2026-01-02T00:00:00Z",
      "Phase: design 2026-01-02T00:00:00Z..2026-01-02T00:20:00Z\r\n",
    ),
    merged(
      3,
      "2026-01-03T00:00:00Z",
      "Phase: not a phase line\nPhase: design 2026-01-03T00:00:00Z",
    ),
  ]);
  assert.deepEqual(history.runs[0]?.phases, [
    { phase: "design", start: "2026-01-01T00:00:00Z", end: "2026-01-01T00:10:00Z" },
    { phase: "task-1", start: "2026-01-01T00:10:00Z", end: "2026-01-01T00:40:00Z" },
    { phase: "task-1-round-1", start: "2026-01-01T00:40:00Z", end: "2026-01-01T00:50:00Z" },
  ]);
  assert.deepEqual(
    history.phases.map((p) => [p.phase, p.runs, p.totalSeconds, p.sampleNote]),
    [
      ["design", 2, 1800, "only 2 runs; ten runs is not enough to compare two designs"],
      ["implement", 1, 1800, "only 1 run; ten runs is not enough to compare two designs"],
      ["review", 1, 600, "only 1 run; ten runs is not enough to compare two designs"],
    ],
  );
  assert.deepEqual(history.unread, []);
});

const DESIGN = "**[workflow]** Design";

const designComment = (...answers: readonly string[]): string =>
  [DESIGN, "", "# Design", "", "body", "", "## Design review", "", ...answers, ""].join("\n");

test("historyGroups gives each run its design runner, its issue and its design review", () => {
  const prs = [
    merged(
      1,
      "2026-01-01T00:00:00Z",
      `Closes #11\n\nbody\n${record("standard", "file", 1, 0, "agy")}`,
    ),
    merged(2, "2026-01-02T00:00:00Z", `Closes #12\n\n${record("standard", "file", 1, 0)}`),
    merged(
      3,
      "2026-01-03T00:00:00Z",
      `Implements #13\n\n${record("standard", "file", 1, 0, "none")}`,
    ),
    merged(4, "2026-01-04T00:00:00Z", `Closes #14\n\n${record("standard", "file", 1, 0)}`),
  ];
  const comments = new Map([
    [
      11,
      designComment(
        "- DR1 taken (plugins/a.ts): t — r",
        "- DR2 rejected (plugins/b.ts): t — r",
        "- DR3 rejected (plugins/c/): t — r",
        "- DR4 rejected (plugins/d.ts): t — r",
        "a stray line",
      ),
    ],
    [12, `${DESIGN}\n\nno review section\n`],
  ]);
  const signals = new Map([
    [
      1,
      signal(false, false, [
        { pr: 20, files: ["plugins/c/deep/e.ts"] },
        { pr: 21, files: ["plugins/b.ts", "plugins/c/f.ts"] },
        { pr: 22, files: ["plugins/d.tsx", "plugins/dd.ts"] },
      ]),
    ],
  ]);
  const history = historyGroups(prs, signals, comments);
  assert.deepEqual(
    history.runs.map((r) => [r.pr, r.designRunner, r.issue, r.designReview]),
    [
      [
        1,
        "agy",
        11,
        {
          taken: 1,
          rejected: 3,
          missed: [
            { finding: 2, fixedBy: 21 },
            { finding: 3, fixedBy: 20 },
          ],
          unread: ["a stray line"],
        },
      ],
      [2, "claude", 12, null],
      [3, "none", null, null],
      [4, "claude", 14, null],
    ],
  );
});

test("historyGroups lists designRunners in the order agy, claude, none with rates and a note", () => {
  const prs = [
    merged(1, "2026-01-01T00:00:00Z", record("standard", "file", 1, 0, "none")),
    merged(2, "2026-01-02T00:00:00Z", `Closes #12\n${record("standard", "file", 1, 0, "claude")}`),
    merged(3, "2026-01-03T00:00:00Z", record("high", "file", 1, 0, "claude")),
    merged(4, "2026-01-04T00:00:00Z", record("standard", "default", 1, 0, "claude")),
    merged(5, "2026-01-05T00:00:00Z", `Closes #15\n${record("standard", "file", 1, 0, "agy")}`),
  ];
  const signals = new Map([
    [2, signal(true, false, [{ pr: 9, files: ["x.ts"] }])],
    [3, signal(false, true)],
    [5, signal(false, true)],
  ]);
  const comments = new Map([
    [12, designComment("- DR1 rejected (x.ts): t — r", "- DR2 taken (y.ts): t — r")],
    [15, designComment("None.")],
  ]);
  const history = historyGroups(prs, signals, comments);
  const note = (n: number): string =>
    `only ${n} run${n === 1 ? "" : "s"}; ten runs is not enough to compare two designs`;
  assert.deepEqual(history.designRunners, [
    {
      designRunner: "agy",
      runs: 1,
      reverted: 0,
      revertRate: 0,
      fixWithin14d: 1,
      fixRate: 1,
      reviewed: 1,
      taken: 0,
      rejected: 0,
      missed: 0,
      sampleNote: note(1),
    },
    {
      designRunner: "claude",
      runs: 3,
      reverted: 1,
      revertRate: 0.33,
      fixWithin14d: 1,
      fixRate: 0.33,
      reviewed: 1,
      taken: 1,
      rejected: 1,
      missed: 1,
      sampleNote: note(3),
    },
    {
      designRunner: "none",
      runs: 1,
      reverted: 0,
      revertRate: 0,
      fixWithin14d: 0,
      fixRate: 0,
      reviewed: 0,
      taken: 0,
      rejected: 0,
      missed: 0,
      sampleNote: note(1),
    },
  ]);
  assert.deepEqual(historyGroups([]).designRunners, []);
});

test("runIssues lists the Closes issue of each run once", () => {
  assert.deepEqual(
    runIssues([
      merged(1, "2026-01-01T00:00:00Z", `Closes #7\n${record("standard", "file", 1, 0)}`),
      merged(2, "2026-01-02T00:00:00Z", "Closes #8\nno record"),
      merged(3, "2026-01-03T00:00:00Z", `Closes #7\n${record("standard", "file", 1, 0)}`),
      merged(4, "2026-01-04T00:00:00Z", `Implements #9\n${record("standard", "file", 1, 0)}`),
    ]),
    [7],
  );
});
