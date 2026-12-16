import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WAIT_SECONDS,
  waitParentsOf,
  waitStep,
  type HcAnswer,
  type WaitAnswer,
  type AgentState,
  type DriveTerminal,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/herdr.ts";
import {
  candidatesOf,
  outcomeOf,
  plan,
  roundOf,
  staleHashOf,
  startsProject,
  waitsOf,
  type IssueEnd,
  type NextRead,
  type OpenIssue,
  type TickState,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/pick.ts";
import type { Next } from "../plugins/annetaan/scripts/pure/project-view.ts";

const URL = "https://github.com/o/r/issues";

const term = (
  terminal: string,
  issue: number | null,
  status: AgentState | null,
  more: Partial<DriveTerminal> = {},
): DriveTerminal => ({
  terminal,
  kind: issue === null ? "deps" : "workflow",
  issue,
  live: true,
  status,
  statusMs: 100,
  parent: null,
  ...more,
});

test("the drive waits on itself first, then on each distinct parent, finished terminals included", () => {
  assert.deepEqual(waitParentsOf("t1", []), ["t1"]);
  assert.deepEqual(
    waitParentsOf("t1", [
      term("t2", 5, "working", { parent: "t0x" }),
      term("t3", 6, null, { parent: "t1", live: false }),
      term("t4", 7, "done", { parent: "t0y", live: false }),
      term("t5", 8, "done", { parent: "t0x" }),
      term("t6", 9, "working"),
    ]),
    ["t1", "t0x", "t0y"],
  );
});

const said = (parent: string, answer: HcAnswer, seconds = 30): WaitAnswer => ({
  parent,
  seconds,
  answer,
});

test("one parent gets the whole ceiling, several get 30 seconds each in turn, never past what is left", () => {
  assert.deepEqual(waitStep(["t1"], [], 0, null), {
    status: "wait",
    parent: "t1",
    seconds: WAIT_SECONDS,
  });
  assert.deepEqual(waitStep(["t1"], [], 40_500, null), {
    status: "wait",
    parent: "t1",
    seconds: 500,
  });
  assert.deepEqual(waitStep(["t1", "t0x"], [], 0, null), {
    status: "wait",
    parent: "t1",
    seconds: 30,
  });
  assert.deepEqual(waitStep(["t1", "t0x"], [said("t1", "timeout")], 30_000, null), {
    status: "wait",
    parent: "t0x",
    seconds: 30,
  });
  assert.deepEqual(
    waitStep(["t1", "t0x"], [said("t1", "timeout"), said("t0x", "timeout")], 60_000, null),
    { status: "wait", parent: "t1", seconds: 30 },
  );
  assert.deepEqual(waitStep(["t1", "t0x"], [], 525_000, null), {
    status: "wait",
    parent: "t1",
    seconds: 15,
  });
});

test("a child in any answer wakes the drive, a round of empty answers is none, and the ceiling is timeout", () => {
  assert.deepEqual(waitStep(["t1", "t0x"], [said("t1", "timeout"), said("t0x", "news")], 0, null), {
    status: "woke",
  });
  assert.deepEqual(waitStep(["t1"], [said("t1", "empty")], 0, null), { status: "none" });
  assert.deepEqual(waitStep(["t1", "t0x"], [said("t1", "empty"), said("t0x", "empty")], 0, null), {
    status: "none",
  });
  assert.deepEqual(
    waitStep(["t1", "t0x"], [said("t1", "empty"), said("t0x", "timeout")], 30_000, null),
    {
      status: "wait",
      parent: "t1",
      seconds: 30,
    },
  );
  assert.deepEqual(
    waitStep(
      ["t1", "t0x"],
      [said("t1", "timeout"), said("t0x", "empty"), said("t1", "empty")],
      0,
      null,
    ).status,
    "none",
  );
  assert.deepEqual(waitStep(["t1"], [said("t1", "timeout", WAIT_SECONDS)], 0, null), {
    status: "timeout",
  });
  assert.deepEqual(waitStep(["t1", "t0x"], [said("t1", "timeout")], WAIT_SECONDS * 1000, null), {
    status: "timeout",
  });
});

test("a parent that no longer exists leaves the round", () => {
  assert.deepEqual(
    waitStep(["t1", "t0x", "t0y"], [said("t1", "timeout"), said("t0x", "gone")], 0, null),
    {
      status: "wait",
      parent: "t0y",
      seconds: 30,
    },
  );
  assert.deepEqual(waitStep(["t1", "t0x"], [said("t1", "empty"), said("t0x", "gone")], 0, null), {
    status: "none",
  });
  assert.deepEqual(
    waitStep(["t1", "t0x"], [said("t1", "timeout"), said("t0x", "gone")], 30_000, null),
    {
      status: "wait",
      parent: "t1",
      seconds: WAIT_SECONDS - 30,
    },
  );
});

const paused = (seconds: number): WaitAnswer => ({ parent: null, seconds, answer: "paused" });

test("waitStep with a future held time waits instead of none and wakes at that time", () => {
  assert.deepEqual(waitStep(["t1"], [said("t1", "empty")], 0, 120_000), {
    status: "pause",
    seconds: 30,
  });
  assert.deepEqual(
    waitStep(["t1", "t0x"], [said("t1", "empty"), said("t0x", "empty")], 0, 10_000),
    { status: "pause", seconds: 10 },
  );
  assert.deepEqual(waitStep(["t1"], [said("t1", "empty"), paused(30)], 30_000, 120_000), {
    status: "wait",
    parent: "t1",
    seconds: 90,
  });
  assert.deepEqual(waitStep(["t1"], [said("t1", "empty"), paused(30)], 0, 120_000), {
    status: "wait",
    parent: "t1",
    seconds: 90,
  });
  assert.deepEqual(waitStep(["t1"], [], 0, 10_000), { status: "wait", parent: "t1", seconds: 10 });
  assert.deepEqual(waitStep(["t1"], [said("t1", "timeout", 120)], 0, 120_000), {
    status: "woke",
  });
  assert.deepEqual(waitStep(["t1"], [said("t1", "empty")], 120_000, 120_000), { status: "woke" });
  assert.deepEqual(waitStep(["t1"], [said("t1", "empty")], WAIT_SECONDS * 1000, 3_600_000), {
    status: "timeout",
  });
  for (const elapsedMs of [0, 1_500, 30_000, 59_000, 119_000]) {
    for (const answers of [[], [said("t1", "empty")], [said("t1", "timeout")]]) {
      const step = waitStep(["t1", "t0x"], answers, elapsedMs, 120_000);
      assert.notEqual(step.status, "none");
      if (step.status === "wait" || step.status === "pause") {
        assert.ok(step.seconds * 1000 <= 120_000 - elapsedMs, `${step.seconds} s at ${elapsedMs}`);
      }
    }
  }
});

test("waitStep with a past held time returns woke before any wait", () => {
  for (const heldInMs of [-60_000, 0, 500]) {
    assert.deepEqual(waitStep(["t1"], [], 0, heldInMs), { status: "woke" });
    assert.deepEqual(waitStep(["t1", "t0x"], [], 0, heldInMs), { status: "woke" });
  }
});

const end = (number: number, closedAtMs: number | null = null): IssueEnd => ({
  number,
  url: `${URL}/${number}`,
  open: closedAtMs === null,
  closedAtMs,
  prs: [],
});

const issue = (number: number, more: Partial<OpenIssue> = {}): OpenIssue => ({
  number,
  url: `${URL}/${number}`,
  labels: [],
  project: false,
  inSet: true,
  hold: false,
  blockedBy: [],
  fingerprint: `f${number}`,
  record: { fingerprint: `f${number}`, files: [] },
  ...more,
});

const finishedDeps = term("td", null, "done");

const state = (more: Partial<TickState> = {}): TickState => ({
  runs: 2,
  terminals: [finishedDeps],
  ends: new Map(),
  shown: new Set(),
  issues: [],
  lastStale: null,
  ...more,
});

const ends = (...list: readonly IssueEnd[]): ReadonlyMap<number, IssueEnd> =>
  new Map(list.map((e) => [e.number, e]));

const next = (step: Next["next"], why: string, issues: readonly number[] = []): Next => ({
  next: step,
  why,
  issues,
  url: null,
  fingerprint: "",
  held: [],
});

const startedNumbers = (s: TickState, nexts: ReadonlyMap<number, NextRead> = new Map()) =>
  plan(s, nexts).starts.map((start) => start.issue);

test("a run whose done report comes after its issue closed is finished", () => {
  const shown = new Set(["t1"]);
  assert.equal(outcomeOf(term("t1", 5, "done", { statusMs: 200 }), end(5, 100), shown), "finished");
  assert.equal(outcomeOf(term("t1", 5, null, { live: false }), end(5, 100), shown), "finished");
  const s = state({
    terminals: [finishedDeps, term("t1", 5, "done", { statusMs: 200 })],
    ends: ends(end(5, 100)),
  });
  assert.deepEqual(
    roundOf(s).judged.map((j) => j.outcome),
    ["finished", "finished"],
  );
});

test("a run whose done report came before its issue closed is ended, not finished", () => {
  assert.equal(outcomeOf(term("t1", 5, "done", { statusMs: 50 }), end(5, 100), new Set()), "ended");
  assert.equal(outcomeOf(term("t1", 5, "done"), end(5), new Set()), "ended");
  assert.equal(outcomeOf(term("t1", 5, "working"), end(5, 100), new Set()), "going");
});

test("a finished terminal no tab shows is released and holds nothing", () => {
  const released = term("t1", 5, null, { live: false });
  assert.equal(outcomeOf(released, end(5), new Set()), "released");
  assert.equal(outcomeOf(released, end(5), new Set(["t1"])), "exited");
  const s = state({ terminals: [finishedDeps, released], ends: ends(end(5)), issues: [issue(5)] });
  const round = roundOf(s);
  assert.deepEqual([...round.held], []);
  assert.deepEqual(startedNumbers(s), [5]);
});

test("a blocked, errored, ended or exited run holds its issue", () => {
  const cases: readonly (readonly [DriveTerminal, string])[] = [
    [term("t1", 5, "blocked"), "asks"],
    [term("t1", 5, "error"), "error"],
    [term("t1", 5, "done"), "ended"],
    [term("t1", 5, null, { live: false }), "exited"],
  ];
  for (const [t, outcome] of cases) {
    const s = state({
      terminals: [finishedDeps, t],
      ends: ends(end(5)),
      shown: new Set(["t1"]),
      issues: [issue(5), issue(6)],
    });
    const round = roundOf(s);
    assert.equal(round.judged[1]?.outcome, outcome);
    assert.deepEqual([...round.held], [5], outcome);
    assert.deepEqual(startedNumbers(s), [6], outcome);
    assert.deepEqual(
      waitsOf(s, new Map(), "proj").filter((w) => w.why === outcome),
      [{ why: outcome, url: `${URL}/5`, terminal: "t1", session: "proj: #5", prs: [] }],
    );
  }
});

test("a plain issue labelled doing is taken and never startable", () => {
  const s = state({
    issues: [issue(5, { labels: ["doing"] }), issue(6)],
    ends: ends({
      ...end(5),
      prs: [{ url: "https://github.com/o/r/pull/9", draft: true, state: "OPEN" }],
    }),
  });
  assert.deepEqual(startedNumbers(s), [6]);
  assert.deepEqual(
    waitsOf(s, new Map(), "proj").filter((w) => w.why === "taken"),
    [
      {
        why: "taken",
        url: `${URL}/5`,
        prs: [{ url: "https://github.com/o/r/pull/9", draft: true, state: "OPEN" }],
      },
    ],
  );
  const parent = state({ issues: [issue(7, { labels: ["doing", "project"], project: true })] });
  assert.deepEqual(startedNumbers(parent, new Map([[7, next("issue", "workable", [8])]])), [7]);
});

test("a project parent starts only on split, doctor, issue, project-pr, or user with merge-project-pr or cleanup", () => {
  const starts: readonly Next[] = [
    next("split", "file"),
    next("doctor", "order"),
    next("issue", "workable", [8]),
    next("project-pr", "open"),
    next("user", "merge-project-pr"),
    next("user", "cleanup"),
  ];
  const waits: readonly Next[] = [
    next("user", "held", [8]),
    next("user", "decisions", [7]),
    next("user", "waits"),
    next("done", "closed"),
  ];
  const s = state({ issues: [issue(7, { project: true, labels: ["project"] })] });
  for (const n of starts) {
    assert.equal(startsProject(n), true, `${n.next} ${n.why}`);
    assert.deepEqual(plan(s, new Map([[7, n]])).starts, [
      { kind: "pj-auto", issue: 7, url: `${URL}/7` },
    ]);
  }
  for (const n of waits) {
    assert.equal(startsProject(n), false, `${n.next} ${n.why}`);
    assert.deepEqual(plan(s, new Map([[7, n]])).starts, []);
  }
  assert.equal(startsProject({ failure: "#7 has no From: line" }), false);
  assert.deepEqual(waitsOf(s, new Map([[7, next("user", "held", [8])]]), "proj"), [
    { why: "project", url: `${URL}/7`, next: "user", reason: "held", issues: [`${URL}/8`] },
  ]);
});

const random = (seed: number): (() => number) => {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
};

test("no startable issue has an open blocker", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = random(seed);
    const count = 2 + Math.floor(r() * 10);
    const issues = Array.from({ length: count }, (_, i) => {
      const n = i + 1;
      const blockedBy = Array.from({ length: count }, (_, j) => j + 1).filter(
        (m) => m !== n && r() < 0.2,
      );
      return issue(n, {
        blockedBy,
        labels: r() < 0.2 ? ["doing"] : [],
        hold: r() < 0.1,
        inSet: r() < 0.9,
      });
    });
    const s = state({ runs: 1 + Math.floor(r() * 4), issues });
    for (const start of plan(s, new Map()).starts) {
      const found = issues.find((i) => i.number === start.issue);
      assert.deepEqual(found?.blockedBy, [], `seed ${seed}: #${start.issue} has an open blocker`);
      assert.equal(found?.inSet, true, `seed ${seed}`);
    }
  }
});

test("free slots count only going runs, and the deps terminal counts for none", () => {
  const issues = [issue(5), issue(6), issue(7), issue(8)];
  const going = state({
    runs: 3,
    terminals: [
      finishedDeps,
      term("t1", 1, "working"),
      term("t2", 2, "blocked"),
      term("t3", 3, "done"),
    ],
    ends: ends(end(1), end(2), end(3)),
    issues,
  });
  assert.equal(roundOf(going).free, 2);
  assert.deepEqual(startedNumbers(going), [5, 6]);
  const depsGoing = state({ runs: 2, terminals: [term("td", null, "working")], issues });
  assert.equal(roundOf(depsGoing).free, 2);
  const full = state({
    runs: 1,
    terminals: [term("t1", 1, "idle")],
    ends: ends(end(1)),
    issues,
  });
  assert.equal(roundOf(full).free, 0);
  assert.deepEqual(plan(full, new Map()).starts, []);
});

test("no run starts in a round before its deps run finished", () => {
  const issues = [issue(5), issue(6)];
  const none = state({ terminals: [], issues });
  assert.deepEqual(plan(none, new Map()).starts, [{ kind: "deps", issue: null, url: null }]);
  for (const status of ["working", "idle", null] as const) {
    assert.deepEqual(
      plan(state({ terminals: [term("td", null, status)], issues }), new Map()).starts,
      [],
    );
  }
  for (const status of ["blocked", "error"] as const) {
    assert.deepEqual(
      plan(state({ terminals: [term("td", null, status)], issues }), new Map()).starts,
      [],
    );
  }
  assert.deepEqual(startedNumbers(state({ issues })), [5, 6]);
});

test("the drive is idle only when no terminal is going and nothing can start", () => {
  assert.equal(plan(state({ issues: [] }), new Map()).idle, true);
  assert.equal(plan(state({ issues: [issue(5)] }), new Map()).idle, false);
  assert.equal(plan(state({ terminals: [], issues: [] }), new Map()).idle, false);
  assert.equal(
    plan(
      state({ terminals: [finishedDeps, term("t1", 1, "working")], ends: ends(end(1)) }),
      new Map(),
    ).idle,
    false,
  );
  assert.equal(
    plan(
      state({
        terminals: [finishedDeps, term("t1", 1, "blocked")],
        ends: ends(end(1)),
        issues: [issue(1)],
      }),
      new Map(),
    ).idle,
    true,
  );
  assert.equal(plan(state({ terminals: [term("td", null, "blocked")] }), new Map()).idle, true);
});

test("a done or finished deps terminal is removed and never held, and its stale issues are left out of the pick", () => {
  const stale = issue(5, { record: null });
  const issues = [stale, issue(6), issue(7, { record: { fingerprint: "old", files: [] } })];
  for (const deps of [term("td", null, "done"), term("td", null, null, { live: false })]) {
    for (const shown of [new Set<string>(), new Set(["td"])]) {
      const s = state({ terminals: [deps], shown, issues });
      const round = roundOf(s);
      assert.equal(round.judged[0]?.outcome, "finished");
      assert.equal(round.deps, "pick");
      assert.deepEqual(
        candidatesOf(s, round).map((i) => i.number),
        [6],
      );
      assert.deepEqual(startedNumbers(s), [6]);
    }
  }
  const s = state({
    terminals: [term("td", null, "done")],
    issues: [stale, issue(7, { record: null })],
  });
  assert.deepEqual(
    waitsOf(s, new Map(), "proj").filter((w) => w.why === "unjudged"),
    [{ why: "unjudged", issues: [`${URL}/5`, `${URL}/7`] }],
  );
  const pjAuto = term("t1", 7, "working", { kind: "pj-auto" });
  const held = roundOf(
    state({
      terminals: [term("td", null, "done"), pjAuto],
      ends: ends(end(7)),
      issues: [issue(7, { project: true, fingerprint: "changed" }), issue(8)],
    }),
  );
  assert.deepEqual(
    held.judged.map((j) => j.outcome),
    ["finished", "going"],
  );
  assert.deepEqual(held.stale, []);
});

test("after a round whose ex-deps left an issue stale, the next round starts ex-deps before any run", () => {
  const issues = [issue(5, { record: null }), issue(6), issue(8)];
  const first = state({ runs: 1, terminals: [term("td", null, "done")], issues });
  assert.deepEqual(startedNumbers(first), [6]);
  const next = state({
    runs: 1,
    terminals: [term("t1", 6, "done", { statusMs: 300 })],
    ends: ends(end(6, 200)),
    issues: [issue(5, { record: null }), issue(8)],
  });
  assert.equal(roundOf(next).judged[0]?.outcome, "finished");
  assert.deepEqual(plan(next, new Map()).starts, [{ kind: "deps", issue: null, url: null }]);
});

test("a blocked or errored deps terminal stops every pick until it is released", () => {
  const issues = [issue(5), issue(6)];
  for (const [status, outcome] of [
    ["blocked", "asks"],
    ["error", "error"],
  ] as const) {
    const s = state({ terminals: [term("td", null, status)], shown: new Set(["td"]), issues });
    const round = roundOf(s);
    assert.equal(round.judged[0]?.outcome, outcome);
    assert.equal(round.deps, "waits");
    const planned = plan(s, new Map());
    assert.deepEqual(planned.starts, []);
    assert.equal(planned.idle, true);
    assert.deepEqual(
      waitsOf(s, new Map(), "proj").filter((w) => w.why === "deps"),
      [{ why: "deps", terminal: "td", session: "proj: ex-deps", status }],
    );
    const closed = state({
      terminals: [term("td", null, null, { live: false })],
      issues,
    });
    assert.equal(roundOf(closed).judged[0]?.outcome, "finished");
    assert.deepEqual(startedNumbers(closed), [5, 6]);
  }
});

const files = (number: number, list: readonly string[], more: Partial<OpenIssue> = {}): OpenIssue =>
  issue(number, { record: { fingerprint: `f${number}`, files: list }, ...more });

test("two candidates whose records share a file never start in one tick, even with no edge between them", () => {
  const s = state({
    runs: 3,
    issues: [
      files(5, ["src/x.ts"]),
      files(6, ["src/"]),
      files(7, ["src/y.ts"]),
      files(8, ["docs/a.md"]),
    ],
  });
  assert.deepEqual(startedNumbers(s), [5, 7, 8]);
  assert.deepEqual(
    startedNumbers(state({ runs: 1, issues: [files(5, ["a"]), files(6, ["b"])] })),
    [5],
  );
});

test("a candidate sharing a file with an issue a drive terminal holds does not start", () => {
  for (const t of [term("t1", 4, "working"), term("t1", 4, "blocked"), term("t1", 4, "done")]) {
    const s = state({
      terminals: [finishedDeps, t],
      ends: ends(end(4)),
      issues: [files(4, ["src/x.ts"]), files(5, ["src/x.ts"]), files(6, ["src/y.ts"])],
    });
    assert.deepEqual(startedNumbers(s), [6]);
  }
  const released = state({
    terminals: [finishedDeps, term("t1", 4, null, { live: false })],
    ends: ends(end(4)),
    issues: [files(4, ["src/x.ts"]), files(5, ["src/x.ts"])],
  });
  assert.deepEqual(startedNumbers(released), [4]);
});

test("with nothing going and an unheld stale issue, a stale set that changed starts ex-deps instead of idle", () => {
  const stale = issue(9, { record: null });
  const s = state({ issues: [stale] });
  const planned = plan(s, new Map());
  assert.deepEqual(planned.starts, [{ kind: "deps", issue: null, url: null }]);
  assert.equal(planned.idle, false);
  assert.equal(planned.staleHash, staleHashOf([stale]));
  const other = state({ issues: [stale], lastStale: staleHashOf([issue(8, { record: null })]) });
  assert.deepEqual(plan(other, new Map()).starts, [{ kind: "deps", issue: null, url: null }]);
  const busy = state({
    terminals: [finishedDeps, term("t1", 4, "working")],
    ends: ends(end(4)),
    issues: [stale, files(4, [])],
  });
  assert.deepEqual(plan(busy, new Map()).starts, []);
  assert.equal(plan(busy, new Map()).idle, false);
});

test("with nothing going and the same stale set the last ex-deps started on, the drive goes idle and lists it unjudged", () => {
  const stale = issue(9, { record: null });
  const s = state({
    issues: [stale, issue(10, { blockedBy: [9] })],
    lastStale: staleHashOf([stale]),
  });
  const planned = plan(s, new Map());
  assert.deepEqual(planned.starts, []);
  assert.equal(planned.idle, true);
  assert.deepEqual(
    waitsOf(s, new Map(), "proj").filter((w) => w.why === "unjudged"),
    [{ why: "unjudged", issues: [`${URL}/9`] }],
  );
  const held = state({
    terminals: [finishedDeps, term("t1", 9, "blocked")],
    ends: ends(end(9)),
    issues: [stale],
  });
  assert.equal(plan(held, new Map()).idle, true);
});
