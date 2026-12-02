import { test } from "node:test";
import assert from "node:assert/strict";
import {
  historyGroups,
  MIN_SAMPLE_RUNS,
  parseLevelFile,
  perTask,
  sampleNote,
  showFields,
  withFallback,
  type MergedPr,
} from "../plugins/annetaan/scripts/pure/level-file.ts";
import { summarizeDecisionWaits } from "../plugins/annetaan/scripts/pure/decision-waits.ts";
import type { PrSignal } from "../plugins/annetaan/scripts/pure/reverts.ts";

const file = (level: string, evaluated: string, reviewBy: string, runner?: string): string =>
  `---\nlevel: ${level}\n${runner === undefined ? "" : `runner: ${runner}\n`}evaluated: ${evaluated}\nreview-by: ${reviewBy}\n---\n\n# Level\n`;

test("parseLevelFile reads the level and the two dates from the front matter", () => {
  assert.deepEqual(parseLevelFile(file("high", "2026-01-01", "2026-04-01")), {
    invalid: null,
    level: "high",
    evaluated: "2026-01-01",
    reviewBy: "2026-04-01",
    runner: "agy",
  });
});

test("parseLevelFile reads runner and gives agy without the line", () => {
  const runnerOf = (text: string): string | null => {
    const parsed = parseLevelFile(text);
    return parsed.invalid === null ? parsed.runner : null;
  };
  assert.equal(runnerOf(file("high", "2026-01-01", "2026-04-01", "claude")), "claude");
  assert.equal(runnerOf(file("high", "2026-01-01", "2026-04-01", "agy")), "agy");
  assert.equal(runnerOf(file("high", "2026-01-01", "2026-04-01")), "agy");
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
  assert.deepEqual(parseLevelFile(file("high", "2026-01-01", "2026-04-01", "codex")), {
    invalid: "runner is not agy or claude",
  });
  assert.deepEqual(parseLevelFile(file("high", "2026-01-01", "2026-04-01", "")), {
    invalid: "runner is not agy or claude",
  });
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

test("showFields gives the file's runner, and agy when there is no file, the file is ignored or the branch cannot be read", () => {
  const today = "2026-02-01";
  const claude = {
    problem: null,
    ref: "origin/main",
    text: file("high", "2026-01-01", "2026-04-01", "claude"),
  };
  assert.equal(showFields(claude, null, today)["runner"], "claude");
  assert.equal(showFields(claude, "standard", today)["runner"], "claude");
  assert.equal(
    showFields({ problem: null, ref: "origin/main", text: null }, null, today)["runner"],
    "agy",
  );
  const ignored = {
    problem: null,
    ref: "origin/main",
    text: file("low", "2026-01-01", "2026-04-01", "claude"),
  };
  assert.equal(showFields(ignored, null, today)["runner"], "agy");
  assert.equal(
    showFields({ problem: "origin names no default branch" }, null, today)["runner"],
    "agy",
  );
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

test("perTask rounds half to even on the binary value, as Python's round does", () => {
  assert.equal(perTask(1, 8), 0.12);
  assert.equal(perTask(3, 8), 0.38);
  assert.equal(perTask(1, 3), 0.33);
  assert.equal(perTask(2, 1), 2);
  assert.equal(perTask(1, 0), null);
});

const record = (level: string, source: string, tasks: number, rounds: number, findings: number) =>
  `Level: ${level} (${source}) · tasks ${tasks} · task rounds ${rounds} · integration rounds 1 · findings ${findings}`;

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

const signal = (reverted: boolean, fixWithin14d: boolean): PrSignal => ({
  reverted,
  revertedBy: reverted ? 99 : null,
  fixWithin14d,
  fixedBy: fixWithin14d ? 98 : null,
});

test("historyGroups keeps the last Level: line of each pull request and groups by level and source", () => {
  const history = historyGroups([
    merged(3, "2026-01-03T00:00:00Z", `${record("high", "file", 1, 3, 2)}\r\n`),
    merged(
      1,
      "2026-01-01T00:00:00Z",
      `${record("standard", "default", 9, 9, 9)}\n${record("standard", "file", 2, 3, 1)}`,
    ),
    merged(2, "2026-01-02T00:00:00Z", `Level: odd\n${record("standard", "file", 2, 2, 0)}`),
    merged(4, "2026-01-04T00:00:00Z", "no record"),
  ]);
  assert.deepEqual(
    history.runs.map((r) => r.pr),
    [1, 2, 3],
  );
  assert.deepEqual(history.unread, [{ pr: 2, line: "Level: odd" }]);
  const note = (n: number): string =>
    `only ${n} run${n === 1 ? "" : "s"}; ten runs is not enough to compare two designs`;
  assert.deepEqual(history.groups, [
    {
      level: "standard",
      source: "file",
      runs: 2,
      tasks: 4,
      taskRounds: 5,
      integrationRounds: 2,
      findings: 1,
      reverted: 0,
      fixWithin14d: 0,
      sendBacks: 1,
      sendBacksPerTask: 0.25,
      findingsPerTask: 0.25,
      revertRate: 0,
      fixRate: 0,
      sampleNote: note(2),
    },
    {
      level: "high",
      source: "file",
      runs: 1,
      tasks: 1,
      taskRounds: 3,
      integrationRounds: 1,
      findings: 2,
      reverted: 0,
      fixWithin14d: 0,
      sendBacks: 2,
      sendBacksPerTask: 2,
      findingsPerTask: 2,
      revertRate: 0,
      fixRate: 0,
      sampleNote: note(1),
    },
  ]);
  assert.deepEqual(history.phases, []);
  assert.equal(history.decisionWaits.count, 0);
});

test("sampleNote speaks at ten or fewer and is null above ten", () => {
  assert.equal(MIN_SAMPLE_RUNS, 10);
  assert.equal(sampleNote(1), "only 1 run; ten runs is not enough to compare two designs");
  assert.equal(sampleNote(10), "only 10 runs; ten runs is not enough to compare two designs");
  assert.equal(
    sampleNote(0, "wait"),
    "only 0 waits; ten waits is not enough to compare two designs",
  );
  assert.equal(sampleNote(11), null);
});

test("historyGroups puts the revert and 14-day fix signals on runs, groups and reverts", () => {
  const prs = [
    merged(1, "2026-01-01T00:00:00Z", record("standard", "file", 1, 1, 0)),
    merged(2, "2026-01-02T00:00:00Z", record("standard", "file", 1, 2, 1)),
    merged(3, "2026-01-03T00:00:00Z", record("standard", "file", 1, 1, 0)),
    merged(4, "2026-01-04T00:00:00Z", record("high", "file", 1, 1, 0)),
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
      record("high", "file", 1, 1, 0),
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
        record("standard", "file", 1, 1, 0),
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

test("historyGroups passes the decision waits through", () => {
  const waits = summarizeDecisionWaits(
    [
      {
        number: 7,
        comments: [
          {
            body: "**[pj-auto]** Decision waits\n\n- #7 2026-01-01T00:00:00Z..2026-01-01T01:00:00Z\n",
          },
        ],
      },
    ],
    null,
  );
  const history = historyGroups([], new Map(), waits);
  assert.equal(history.decisionWaits, waits);
  assert.equal(history.decisionWaits.count, 1);
  assert.equal(history.decisionWaits.totalSeconds, 3600);
});
