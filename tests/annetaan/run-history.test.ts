import { test } from "node:test";
import assert from "node:assert/strict";
import type { PrSignal } from "../../plugins/annetaan/scripts/pure/reverts.ts";
import {
  historyGroups,
  perRun,
  runIssues,
  type MergedPr,
} from "../../plugins/annetaan/scripts/pure/run-history.ts";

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
