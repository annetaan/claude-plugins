import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FAILING_GAP_MS,
  FAILING_LABEL,
  UNSTARTED_LABEL,
  unstartedLine,
  unstartedOf,
  FAILING_LIMIT_MS,
  failingOf,
  failingStep,
  lookFits,
  POLL_SECONDS,
  WAIT_CEILING_SECONDS,
  WAIT_TURN_SECONDS,
  waitStep,
  type HcAnswer,
  type WaitAnswer,
  type DriveTerminal,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/herdr.ts";
import { givenBack } from "../plugins/annetaan/skills/ex-drive/scripts/pure/claim.ts";
import type { AgentState } from "../plugins/annetaan/scripts/pure/drive-terminal.ts";
import {
  candidatesOf,
  dashboardParentsToRead,
  dashboardWaitsOf,
  OVERTAKEN_LIMIT_MS,
  overtakenAfter,
  stillUnstarted,
  parentsToRead,
  outcomeOf,
  stopOf,
  plan,
  roundOf,
  startsProject,
  waitsOf,
  type IssueEnd,
  type NextRead,
  type OpenIssue,
  type TickState,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/pick.ts";
import {
  standingOf,
  type Holds,
  type Standing,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/standing.ts";
import type { FileTouch } from "../plugins/annetaan/scripts/pure/deps-record.ts";
import type { Next } from "../plugins/annetaan/scripts/pure/project-view.ts";
import {
  reportKeyOf,
  type GoodReport,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/report.ts";

const URL = "https://github.com/o/r/issues";

const ME = "me";

const NO_ISSUE: ReadonlyMap<number, ReadonlySet<string>> = new Map();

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
  stop: null,
  statusMs: 100,
  createdMs: 1,
  session: null,
  ...more,
});

const said = (answer: HcAnswer, seconds = 30): WaitAnswer => ({ seconds, answer });

const paused = (seconds: number): WaitAnswer => ({ seconds, answer: "paused" });

test("waitStep never returns none or timeout and wakes at POLL_SECONDS", () => {
  assert.deepEqual(waitStep([], 0, null), { status: "wait", seconds: POLL_SECONDS });
  assert.deepEqual(waitStep([], 1, null), { status: "wait", seconds: POLL_SECONDS });
  assert.deepEqual(waitStep([], 999, null), { status: "wait", seconds: POLL_SECONDS });
  assert.deepEqual(waitStep([], 40_500, null), { status: "wait", seconds: POLL_SECONDS - 40 });
  assert.deepEqual(waitStep([said("news")], 0, null), { status: "woke", by: "news" });
  assert.deepEqual(waitStep([said("timeout", POLL_SECONDS)], 0, null), {
    status: "woke",
    by: "poll",
  });
  assert.deepEqual(waitStep([], POLL_SECONDS * 1000, null), { status: "woke", by: "poll" });
  assert.deepEqual(waitStep([said("empty")], 0, null), {
    status: "pause",
    seconds: WAIT_TURN_SECONDS,
  });
  assert.deepEqual(waitStep([said("empty"), paused(30)], 30_000, null), {
    status: "wait",
    seconds: POLL_SECONDS - 30,
  });
  assert.deepEqual(waitStep([said("empty")], (POLL_SECONDS - 10) * 1000, null), {
    status: "pause",
    seconds: 10,
  });
  for (const elapsedMs of [
    0,
    1_500,
    30_000,
    POLL_SECONDS * 1000 - 1_000,
    POLL_SECONDS * 1000,
    400_000,
  ]) {
    for (const answers of [[], [said("empty")], [said("timeout")], [paused(30)]]) {
      for (const heldInMs of [null, -1_000, 500, 60_000, 3_600_000]) {
        const step = waitStep(answers, elapsedMs, heldInMs);
        assert.ok(["woke", "wait", "pause"].includes(step.status), step.status);
        if (step.status !== "woke") {
          const limit = Math.min(POLL_SECONDS * 1000, heldInMs ?? Infinity);
          const waited = answers.reduce(
            (sum, a) => sum + (a.answer === "timeout" || a.answer === "paused" ? a.seconds : 0),
            0,
          );
          const leftMs = limit - Math.max(elapsedMs, waited * 1000);
          assert.ok(step.seconds >= 1, `${step.seconds} s at ${elapsedMs}`);
          assert.ok((step.seconds - 1) * 1000 < leftMs, `${step.seconds} s at ${elapsedMs}`);
          if (step.status === "wait") {
            assert.ok(step.seconds * 1000 >= leftMs, `${step.seconds} s at ${elapsedMs}`);
          }
        }
      }
    }
  }
});

test("waitStep with a future held time wakes at that time, and with a past one at once", () => {
  assert.deepEqual(waitStep([said("empty")], 0, 10_000), { status: "pause", seconds: 10 });
  assert.deepEqual(waitStep([], 0, 10_000), { status: "wait", seconds: 10 });
  assert.deepEqual(waitStep([said("timeout", 60)], 0, 60_000), { status: "woke", by: "held" });
  assert.deepEqual(waitStep([said("empty")], 60_000, 60_000), { status: "woke", by: "held" });
  assert.deepEqual(waitStep([], 0, 500), { status: "wait", seconds: 1 });
  for (const heldInMs of [-60_000, 0]) {
    assert.deepEqual(waitStep([], 0, heldInMs), { status: "woke", by: "held" });
  }
});

test("waitStep ends a look with by news, message, held and poll", () => {
  assert.deepEqual(waitStep([said("empty"), said("news")], 0, 10_000), {
    status: "woke",
    by: "news",
  });
  assert.deepEqual(waitStep([said("message")], 0, null), { status: "woke", by: "message" });
  assert.deepEqual(waitStep([said("timeout", 10)], 0, 10_000), { status: "woke", by: "held" });
  assert.deepEqual(waitStep([said("timeout", POLL_SECONDS)], 0, 3_600_000), {
    status: "woke",
    by: "poll",
  });
});

test("lookFits lets a look start only when it ends by WAIT_CEILING_SECONDS, counting the larger of the clock and the answers", () => {
  const last = WAIT_CEILING_SECONDS - POLL_SECONDS;
  assert.equal(lookFits([], 0), true);
  assert.equal(lookFits([said("timeout", last)], 0), true);
  assert.equal(lookFits([said("timeout", last + 1)], 0), false);
  assert.equal(lookFits([paused(last + 1)], 0), false);
  assert.equal(lookFits([said("empty", last + 1)], 0), true);
  assert.equal(lookFits([], last * 1000), true);
  assert.equal(lookFits([], last * 1000 + 1), false);
  assert.equal(lookFits([said("timeout", 60)], last * 1000 + 1), false);
  const looks = Math.floor(WAIT_CEILING_SECONDS / POLL_SECONDS);
  const answers = Array.from({ length: looks }, () => said("timeout", POLL_SECONDS));
  assert.equal(lookFits(answers.slice(0, looks - 1), 0), true);
  assert.equal(lookFits(answers, 0), false);
});

test("stopOf names how a run stopped whoever holds its issue, and null for one that goes on, finished or was closed", () => {
  const none = new Set<string>();
  const nobody = { ...end(5), assignees: [] };
  assert.equal(stopOf(term("t1", 5, "blocked"), nobody, none), "asks");
  assert.equal(stopOf(term("t1", 5, "error"), nobody, none), "error");
  assert.equal(stopOf(term("t1", 5, "done"), nobody, none), "ended");
  const gone = term("t1", 5, null, { live: false });
  assert.equal(stopOf(gone, nobody, new Set(["t1"])), "exited");
  assert.equal(stopOf(gone, nobody, none), null);
  assert.equal(stopOf(term("t1", 5, "working"), nobody, none), null);
  assert.equal(stopOf(term("t1", 5, "done", { statusMs: 200 }), end(5, 100), none), null);
});

test("givenBack takes only an open issue labelled ask that nobody holds and no person took by hand", () => {
  const issue = { open: true, assignees: [], labels: ["ask", "driving"] };
  assert.equal(givenBack(issue, false), true);
  assert.equal(givenBack({ ...issue, open: false }, false), false);
  assert.equal(givenBack({ ...issue, assignees: [ME] }, false), false);
  assert.equal(givenBack({ ...issue, labels: ["driving"] }, false), false);
  assert.equal(givenBack({ ...issue, labels: ["ask", "doing"] }, false), false);
  assert.equal(givenBack({ ...issue, labels: ["ask", "doing"] }, true), true);
});

const T0 = Date.parse("2026-12-19T02:00:00.000Z");

const isoAt = (ms: number): string => new Date(T0 + ms).toISOString();

test("failingStep starts a streak at the first failure and keeps its start and error while it goes on", () => {
  const first = failingStep(null, { beganMs: T0 - 5_000, endedMs: T0, error: "one" });
  assert.deepEqual(first, {
    status: "again",
    failing: { since: isoAt(0), last: isoAt(0), error: "one" },
  });
  assert.deepEqual(
    failingStep(first.failing, { beganMs: T0 + 120_000, endedMs: T0 + 125_000, error: "two" }),
    { status: "again", failing: { since: isoAt(0), last: isoAt(125_000), error: "one" } },
  );
});

test("failingStep stops at exactly FAILING_LIMIT_MS", () => {
  const kept = { since: isoAt(0), last: isoAt(FAILING_LIMIT_MS - 120_000), error: "one" };
  const endedAt = (endedMs: number) =>
    failingStep(kept, { beganMs: T0 + FAILING_LIMIT_MS - 1_000, endedMs, error: "two" });
  assert.equal(endedAt(T0 + FAILING_LIMIT_MS - 1).status, "again");
  assert.equal(endedAt(T0 + FAILING_LIMIT_MS).status, "stop");
  assert.equal(endedAt(T0 + FAILING_LIMIT_MS).failing.error, "one");
});

test("failingStep starts anew after a gap over FAILING_GAP_MS, measured to the round's start", () => {
  const kept = { since: isoAt(-60_000), last: isoAt(0), error: "one" };
  const endedMs = T0 + 2 * FAILING_LIMIT_MS;
  assert.deepEqual(failingStep(kept, { beganMs: T0 + FAILING_GAP_MS + 1, endedMs, error: "two" }), {
    status: "again",
    failing: {
      since: isoAt(2 * FAILING_LIMIT_MS),
      last: isoAt(2 * FAILING_LIMIT_MS),
      error: "two",
    },
  });
  const slow = failingStep(kept, { beganMs: T0 + FAILING_GAP_MS, endedMs, error: "two" });
  assert.deepEqual([slow.status, slow.failing.since], ["stop", kept.since]);
});

test("failingOf reads the label failingStep's value was written to, and null from anything else", () => {
  const failing = { since: isoAt(0), last: isoAt(1), error: 'a "b"\nc' };
  const of = (labels: Readonly<Record<string, string>>) =>
    failingOf({ address: "t1", created_ms: 1, labels });
  assert.deepEqual(of({ [FAILING_LABEL]: JSON.stringify(failing) }), failing);
  assert.equal(of({}), null);
  for (const text of ["x", "null", "{}", JSON.stringify({ ...failing, last: "soon" })]) {
    assert.equal(of({ [FAILING_LABEL]: text }), null, text);
  }
});

const SHOWN = { number: 50, url: `${URL}/50` };

const idleReport = (since: string, merged: readonly number[]): GoodReport => ({
  status: "idle",
  runs: 2,
  started: [],
  closed: [],
  returned: [],
  superseded: [],
  letGo: [],
  failed: [],
  dashboard: SHOWN,
  digest: {
    since,
    merged: merged.map((number) => ({
      number,
      title: `PR ${number}`,
      url: `https://github.com/o/r/pull/${number}`,
      closes: [],
      decisions: [],
    })),
    decisions: [],
    waits: [],
  },
});

const heldReport = (more: Partial<Record<string, unknown>> = {}): GoodReport =>
  ({
    status: "held",
    runs: 2,
    keep: 10,
    reason: "usage",
    until: "2026-12-18T14:01:00+09:00",
    fiveHour: { usedPercent: 95 },
    sevenDay: { usedPercent: 40 },
    closed: [],
    returned: [],
    superseded: [],
    letGo: [],
    failed: [],
    going: [],
    dashboard: SHOWN,
    ...more,
  }) as GoodReport;

const LISTED = { kind: "workflow", issue: 5, url: `${URL}/5`, terminal: "t3" } as const;

test("reportKeyOf states the status, left, the held reason, keep and usage until, and the digest without since", () => {
  assert.equal(
    reportKeyOf(idleReport("2026-12-17T00:00:00Z", [40])),
    reportKeyOf(idleReport("2026-12-17T00:02:00Z", [40])),
  );
  assert.notEqual(
    reportKeyOf(idleReport("2026-12-17T00:00:00Z", [40])),
    reportKeyOf(idleReport("2026-12-17T00:00:00Z", [40, 41])),
  );
  const held = reportKeyOf(heldReport());
  assert.equal(
    held,
    reportKeyOf(heldReport({ fiveHour: { usedPercent: 99 }, sevenDay: { usedPercent: 41 } })),
  );
  assert.equal(held, reportKeyOf(heldReport({ going: [{ ...LISTED, status: "working" }] })));
  assert.equal(
    held,
    reportKeyOf(
      heldReport({
        closed: [LISTED],
        returned: [{ ...LISTED, outcome: "asks" }],
        superseded: [LISTED],
        letGo: [],
      }),
    ),
  );
  assert.notEqual(held, reportKeyOf(heldReport({ until: "2026-12-18T15:01:00+09:00" })));
  assert.notEqual(held, reportKeyOf(heldReport({ keep: 20 })));
  const unread = (until: string): GoodReport =>
    heldReport({ reason: "unread", until, fiveHour: undefined, sevenDay: undefined });
  assert.equal(
    reportKeyOf(unread("2026-12-18T14:01:00+09:00")),
    reportKeyOf(unread("2026-12-18T14:11:00+09:00")),
  );
  assert.notEqual(held, reportKeyOf(unread("2026-12-18T14:01:00+09:00")));
  const going = (left: readonly number[], status: "working" | "idle"): GoodReport => ({
    status: "going",
    runs: 2,
    started: [],
    left: left.map((issue) => ({ issue, url: `${URL}/${issue}`, to: "you" })),
    closed: [],
    returned: [],
    superseded: [],
    letGo: [],
    failed: [],
    going: [{ ...LISTED, status }],
    dashboard: SHOWN,
  });
  assert.equal(reportKeyOf(going([7], "working")), reportKeyOf(going([7], "idle")));
  assert.notEqual(reportKeyOf(going([7], "working")), reportKeyOf(going([8], "working")));
  assert.notEqual(reportKeyOf(going([], "working")), held);
});

const end = (number: number, closedAtMs: number | null = null): IssueEnd => ({
  number,
  url: `${URL}/${number}`,
  open: closedAtMs === null,
  closedAtMs,
  prs: [],
  assignees: [ME],
  labels: ["driving"],
});

const issue = (number: number, more: Partial<OpenIssue> = {}): OpenIssue => ({
  number,
  title: `Issue ${number}`,
  url: `${URL}/${number}`,
  labels: [],
  assignees: [],
  project: false,
  started: false,
  inProject: false,
  inSet: true,
  hold: false,
  blockedBy: [],
  fingerprint: `f${number}`,
  record: { fingerprint: `f${number}`, files: [] },
  ...more,
});

const tried = (tries: number, ...issues: readonly OpenIssue[]): TickState["tries"] =>
  new Map(
    issues.map(({ number, fingerprint }) => [number, { number, fingerprint, tries }] as const),
  );

const finishedDeps = term("td", null, "done");

const state = (more: Partial<TickState> = {}): TickState => ({
  runs: 2,
  terminals: [finishedDeps],
  ends: new Map(),
  shown: new Set(),
  issues: [],
  tries: new Map(),
  login: ME,
  silent: new Map(),
  depsLocked: false,
  others: [],
  passed: new Map(),
  contested: new Map(),
  settledFiles: [],
  overtaken: new Map(),
  unstarted: new Map(),
  unclosed: new Set(),
  nowMs: T0,
  ...more,
});

const standingsOf = (s: TickState): Readonly<Record<number, Standing>> =>
  Object.fromEntries(roundOf(s).standings);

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

const plannedRuns = (s: TickState, nexts: ReadonlyMap<number, NextRead> = new Map()) => {
  const { starts, shared } = plan(s, nexts);
  return [...starts, ...shared];
};

const startedNumbers = (s: TickState, nexts: ReadonlyMap<number, NextRead> = new Map()) =>
  plannedRuns(s, nexts).map((start) => start.issue);

test("a run whose done report comes after its issue closed is finished", () => {
  const shown = new Set(["t1"]);
  assert.equal(
    outcomeOf(term("t1", 5, "done", { statusMs: 200 }), end(5, 100), shown, ME, NO_ISSUE),
    "finished",
  );
  assert.equal(
    outcomeOf(term("t1", 5, null, { live: false }), end(5, 100), shown, ME, NO_ISSUE),
    "finished",
  );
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
  assert.equal(
    outcomeOf(term("t1", 5, "done", { statusMs: 50 }), end(5, 100), new Set(), ME, NO_ISSUE),
    "ended",
  );
  assert.equal(outcomeOf(term("t1", 5, "done"), end(5), new Set(), ME, NO_ISSUE), "ended");
  assert.equal(outcomeOf(term("t1", 5, "working"), end(5, 100), new Set(), ME, NO_ISSUE), "going");
});

test("a finished terminal no tab shows is released and holds nothing", () => {
  const released = term("t1", 5, null, { live: false });
  assert.equal(outcomeOf(released, end(5), new Set(), ME, NO_ISSUE), "released");
  assert.equal(outcomeOf(released, end(5), new Set(["t1"]), ME, NO_ISSUE), "exited");
  const s = state({ terminals: [finishedDeps, released], ends: ends(end(5)), issues: [issue(5)] });
  assert.deepEqual(standingsOf(s), { 5: "released" });
  assert.deepEqual(startedNumbers(s), []);
});

test("a blocked, errored, ended or exited run is judged by its outcome alone and holds its issue in the round", () => {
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
    assert.deepEqual(standingsOf(s), { 5: "running", 6: "free" }, outcome);
    assert.deepEqual(startedNumbers(s), [6], outcome);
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
    waitsOf(s, new Map()).filter((w) => w.why === "taken"),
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
  const beside = [files(5, ["src/x.ts"], { labels: ["doing"] }), files(6, ["src/x.ts"])];
  assert.deepEqual(startedNumbers(state({ issues: beside })), []);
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
    assert.deepEqual(plannedRuns(s, new Map([[7, n]])), [
      { kind: "pj-auto", issue: 7, url: `${URL}/7` },
    ]);
  }
  for (const n of waits) {
    assert.equal(startsProject(n), false, `${n.next} ${n.why}`);
    assert.deepEqual(plannedRuns(s, new Map([[7, n]])), []);
  }
  assert.equal(startsProject({ failure: "#7 has no From: line" }), false);
  assert.deepEqual(waitsOf(s, new Map([[7, next("user", "held", [8])]])), [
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
    for (const start of plannedRuns(s)) {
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
  assert.deepEqual(plannedRuns(full), []);
});

test("no run starts in a round while its deps run goes", () => {
  const issues = [issue(5), issue(6)];
  for (const status of ["working", null] as const) {
    assert.deepEqual(plannedRuns(state({ terminals: [term("td", null, status)], issues })), []);
  }
  assert.deepEqual(startedNumbers(state({ issues })), [5, 6]);
});

test("the drive is idle only when no terminal is going and nothing can start", () => {
  assert.equal(plan(state({ issues: [] }), new Map()).idle, true);
  assert.equal(plan(state({ issues: [issue(5)] }), new Map()).idle, false);
  assert.equal(
    plan(state({ terminals: [], issues: [issue(5, { record: null })] }), new Map()).idle,
    false,
  );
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
      const s = state({
        terminals: [deps],
        shown,
        issues,
      });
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
  const other = issue(7, { record: null });
  const s = state({
    issues: [stale, other, issue(8, { record: null })],
    tries: new Map([...tried(2, stale), ...tried(3, other), ...tried(1, issue(8))]),
  });
  assert.deepEqual(
    waitsOf(s, new Map()).filter((w) => w.why === "unjudged"),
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

test("a blocked or errored deps terminal with no live lock frees the pick", () => {
  const issues = [issue(5), issue(6)];
  for (const [status, outcome] of [
    ["blocked", "asks"],
    ["error", "error"],
  ] as const) {
    const s = state({
      terminals: [term("td", null, status)],
      shown: new Set(["td"]),
      issues,
    });
    assert.equal(roundOf(s).judged[0]?.outcome, outcome);
    assert.equal(roundOf(s).deps, "pick");
  }
  const closed = state({ terminals: [term("td", null, null, { live: false })], issues });
  assert.equal(roundOf(closed).judged[0]?.outcome, "finished");
  assert.deepEqual(startedNumbers(closed), [5, 6]);
});

const touching = (
  number: number,
  list: readonly FileTouch[],
  more: Partial<OpenIssue> = {},
): OpenIssue => issue(number, { record: { fingerprint: `f${number}`, files: list }, ...more });

const files = (number: number, list: readonly string[], more: Partial<OpenIssue> = {}): OpenIssue =>
  touching(
    number,
    list.map((path) => ({ path, kind: "wide" })),
    more,
  );

test("two candidates that both change a file widely never start in one tick, even with no edge between them", () => {
  const s = state({
    runs: 3,
    issues: [
      files(5, ["src/x.ts"]),
      files(6, ["src/"]),
      files(7, ["src/y.ts"]),
      files(8, ["docs/a.md"]),
    ],
  });
  assert.deepEqual(startedNumbers(s), [8, 5, 7]);
  assert.deepEqual(
    startedNumbers(state({ runs: 1, issues: [files(5, ["a"]), files(6, ["b"])] })),
    [5],
  );
});

test("two candidates that touch different sections of one file start in one tick, and the same section or a wide touch holds one back", () => {
  const started = (a: FileTouch, b: FileTouch) =>
    startedNumbers(state({ runs: 2, issues: [touching(5, [a]), touching(6, [b])] }));
  const path = "README.md";
  const one: FileTouch = { path, kind: "section", section: "One" };
  assert.deepEqual(started(one, { path, kind: "section", section: "Two" }), [5, 6]);
  assert.deepEqual(started(one, { path, kind: "append" }), [5, 6]);
  assert.deepEqual(started(one, one), [5]);
  assert.deepEqual(started(one, { path, kind: "wide" }), [5]);
  assert.deepEqual(started({ path, kind: "wide" }, one), [5]);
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
  assert.deepEqual(startedNumbers(released), [5]);
});

test("issues whose records share only a settled file start together, and a pair that also shares an ordinary file does not", () => {
  const settledFiles = ["plugins/*/plugin.json", "ceilings.json"];
  const candidates = state({
    runs: 4,
    settledFiles,
    issues: [
      files(5, ["plugins/a/plugin.json", "ceilings.json", "src/x.ts"]),
      files(6, ["plugins/a/plugin.json", "ceilings.json", "src/y.ts"]),
      files(7, ["plugins/a/plugin.json", "src/x.ts"]),
    ],
  });
  assert.deepEqual(startedNumbers(candidates), [6, 5]);
  assert.deepEqual(startedNumbers({ ...candidates, settledFiles: [] }), [5]);
  const beside = state({
    runs: 4,
    settledFiles,
    terminals: [finishedDeps, term("t1", 4, "working")],
    ends: ends(end(4)),
    issues: [
      files(4, ["plugins/a/plugin.json", "src/x.ts"]),
      files(5, ["plugins/a/plugin.json"]),
      files(6, ["plugins/a/plugin.json", "src/x.ts"]),
    ],
  });
  assert.deepEqual(startedNumbers(beside), [5]);
});

test("with nothing going and an unheld stale issue, ex-deps starts instead of idle, also beside a run", () => {
  const stale = issue(9, { record: null });
  const planned = plan(state({ terminals: [], issues: [stale] }), new Map());
  assert.deepEqual(planned.starts, [{ kind: "deps", issue: null, url: null }]);
  assert.equal(planned.idle, false);
  const busy = state({
    terminals: [term("t1", 4, "working")],
    ends: ends(end(4)),
    issues: [stale, files(4, [])],
  });
  assert.deepEqual(plan(busy, new Map()).starts, [{ kind: "deps", issue: null, url: null }]);
  assert.equal(plan(busy, new Map()).idle, false);
});

test("with nothing going and a stale issue ex-deps tried twice, the drive goes idle and lists it unjudged", () => {
  const stale = issue(9, { record: null });
  const s = state({
    terminals: [],
    issues: [stale, issue(10, { blockedBy: [9] })],
    tries: tried(2, stale),
  });
  const planned = plan(s, new Map());
  assert.deepEqual([...planned.starts, ...planned.shared], []);
  assert.equal(planned.idle, true);
  assert.deepEqual(
    waitsOf(s, new Map()).filter((w) => w.why === "unjudged"),
    [{ why: "unjudged", issues: [`${URL}/9`] }],
  );
  const held = state({
    terminals: [finishedDeps, term("t1", 9, "blocked")],
    ends: ends(end(9)),
    issues: [stale],
  });
  assert.equal(plan(held, new Map()).idle, true);
});

const run = (terminal: string, issue: number, status: AgentState | null): DriveTerminal =>
  term(terminal, issue, status);

test("a run whose issue is another login's is superseded, also when its done report came after the close, which is finished on an issue of nobody", () => {
  const theirs = (n: number, closedAtMs: number | null = null): IssueEnd => ({
    ...end(n, closedAtMs),
    assignees: ["Rival"],
  });
  const none = new Set<string>();
  assert.equal(outcomeOf(run("t1", 5, "working"), theirs(5), none, ME, NO_ISSUE), "superseded");
  assert.equal(outcomeOf(run("t1", 5, "blocked"), theirs(5), none, ME, NO_ISSUE), "superseded");
  assert.equal(
    outcomeOf(term("t1", 5, null, { live: false }), theirs(5), new Set(["t1"]), ME, NO_ISSUE),
    "superseded",
  );
  assert.equal(
    outcomeOf(term("t1", 5, "done", { statusMs: 50 }), theirs(5, 100), none, ME, NO_ISSUE),
    "superseded",
  );
  assert.equal(
    outcomeOf(term("t1", 5, "done", { statusMs: 200 }), theirs(5, 100), none, ME, NO_ISSUE),
    "superseded",
  );
  assert.equal(
    outcomeOf(
      term("t1", 5, "done", { statusMs: 200 }),
      { ...theirs(5, 100), assignees: [] },
      none,
      ME,
      NO_ISSUE,
    ),
    "finished",
  );
  assert.equal(
    outcomeOf(run("t1", 5, "working"), { ...end(5), assignees: ["ME"] }, none, ME, NO_ISSUE),
    "going",
  );
  const s = state({
    terminals: [finishedDeps, run("t1", 5, "working")],
    ends: ends(theirs(5)),
    issues: [issue(5, { assignees: ["Rival"], labels: ["driving"] })],
  });
  assert.deepEqual(standingsOf(s), { 5: "elsewhere" });
  assert.equal(roundOf(s).free, 2);
  assert.deepEqual(startedNumbers(s), []);
});

test("a deps terminal is judged by its status alone", () => {
  const none = new Set<string>();
  for (const [status, outcome] of [
    ["working", "going"],
    ["idle", "finished"],
    [null, "going"],
    ["blocked", "asks"],
    ["error", "error"],
    ["done", "finished"],
  ] as const) {
    assert.equal(
      outcomeOf(term("td", null, status), undefined, none, ME, NO_ISSUE),
      outcome,
      String(status),
    );
  }
  assert.equal(
    outcomeOf(term("td", null, null, { live: false }), undefined, none, ME, NO_ISSUE),
    "finished",
  );
});

test("an issue assigned to another active holder is never a candidate and its files block overlapping starts", () => {
  const s = state({
    runs: 3,
    issues: [
      files(5, ["src/x.ts"], { assignees: ["Other"] }),
      files(6, ["src/x.ts"]),
      files(7, ["src/y.ts"]),
      files(8, ["src/z.ts"], { assignees: ["Ghost"], labels: ["driving"] }),
      files(9, ["src/z.ts"]),
    ],
    silent: new Map([["someone-else", null]]),
  });
  assert.deepEqual(standingsOf(s), {
    5: "elsewhere",
    6: "free",
    7: "free",
    8: "elsewhere",
    9: "free",
  });
  assert.deepEqual(
    candidatesOf(s, roundOf(s)).map((i) => i.number),
    [6, 7, 9],
  );
  assert.deepEqual(startedNumbers(s), [7]);
  assert.deepEqual(
    waitsOf(s, new Map()).filter((w) => w.why === "taken"),
    [],
  );
});

test("an issue labelled driving whose assignees are all silent is a takeover target, and driving on an unassigned one holds nothing back", () => {
  const s = state({
    issues: [
      issue(5, { assignees: ["Dead"], labels: ["driving"] }),
      issue(6, { assignees: ["Dead", "Alive"], labels: ["driving"] }),
      issue(7, { labels: ["driving"] }),
      issue(8, { labels: ["doing"] }),
    ],
    silent: new Map([["dead", null]]),
  });
  assert.deepEqual(standingsOf(s), { 5: "silent", 6: "elsewhere", 7: "free", 8: "person" });
  assert.deepEqual(startedNumbers(s), [5, 7]);
  assert.deepEqual(
    waitsOf(s, new Map()).filter((w) => w.why === "taken"),
    [{ why: "taken", url: `${URL}/8`, prs: [] }],
  );
});

test("an issue assigned to the own login and labelled driving is an orphan, and one without driving is a person's and never starts", () => {
  const s = state({
    issues: [
      files(5, ["src/a.ts"], { assignees: ["Me"], labels: ["driving"] }),
      files(6, ["src/b.ts"], { assignees: [ME] }),
      files(7, ["src/b.ts"]),
    ],
  });
  assert.deepEqual(standingsOf(s), { 5: "orphan", 6: "person", 7: "free" });
  assert.deepEqual(startedNumbers(s), [5]);
  assert.deepEqual(
    waitsOf(s, new Map()).filter((w) => w.why === "taken"),
    [{ why: "taken", url: `${URL}/6`, prs: [] }],
  );
});

test("a contested own issue never starts, its files hold back others, and a live run on it is superseded", () => {
  const contested = new Map([[5, new Set([ME])]]);
  const s = state({
    issues: [
      files(5, ["src/a.ts"], { assignees: [ME], labels: ["driving"] }),
      files(6, ["src/b.ts"], { assignees: [ME], labels: ["driving"] }),
      files(7, ["src/a.ts"]),
    ],
    contested,
  });
  assert.deepEqual(standingsOf(s), { 5: "announced", 6: "orphan", 7: "free" });
  assert.deepEqual(startedNumbers(s), [6]);
  assert.deepEqual(
    waitsOf(s, new Map()).filter((w) => w.why === "taken"),
    [{ why: "taken", url: `${URL}/5`, prs: [] }],
  );
  const none = new Set<string>();
  const outcome = (t: DriveTerminal, closedAtMs: number | null = null) =>
    outcomeOf(t, end(5, closedAtMs), none, ME, contested);
  for (const status of ["working", "blocked", "error", "done"] as const) {
    assert.equal(outcome(run("t1", 5, status)), "superseded", status);
  }
  assert.equal(outcome(term("t1", 5, "done", { statusMs: 200 }), 100), "finished");
  assert.equal(outcome(term("t1", 5, null, { live: false })), "released");
  assert.equal(outcomeOf(run("t1", 6, "working"), end(6), none, ME, contested), "going");
  const live = { ...s, terminals: [finishedDeps, run("t1", 5, "working")], ends: ends(end(5)) };
  assert.equal(standingsOf(live)[5], "announced");
  assert.equal(roundOf(live).free, 2);
});

test("an announced issue assigned to nobody never starts, holds back its files and shows as taken", () => {
  const s = state({
    issues: [files(5, ["src/a.ts"]), files(6, ["src/a.ts"]), files(7, ["src/b.ts"])],
    contested: new Map([[5, new Set(["dead"])]]),
  });
  assert.deepEqual(standingsOf(s), { 5: "announced", 6: "free", 7: "free" });
  assert.deepEqual(startedNumbers(s), [7]);
  assert.deepEqual(
    waitsOf(s, new Map()).filter((w) => w.why === "taken"),
    [{ why: "taken", url: `${URL}/5`, prs: [] }],
  );
});

test("a project an announcement holds back shows as taken with its pull requests, unassigned or taken from this login", () => {
  const prs = [{ url: "https://github.com/o/r/pull/9", draft: false, state: "OPEN" }] as const;
  const nexts = new Map([[5, next("issue", "ready", [6])]]);
  const unassigned = state({
    ends: ends({ ...end(5), prs }),
    issues: [issue(5, { project: true })],
    contested: new Map([[5, new Set(["dead"])]]),
  });
  const yielded = state({
    ends: unassigned.ends,
    issues: [issue(5, { project: true, assignees: [ME], labels: ["driving"] })],
    contested: new Map([[5, new Set([ME])]]),
  });
  for (const s of [unassigned, yielded]) {
    assert.deepEqual(startedNumbers(s, nexts), []);
    assert.deepEqual(waitsOf(s, nexts), [{ why: "taken", url: `${URL}/5`, prs }]);
  }
});

test("an announcement binds only the login it takes from: a third drive takes over and keeps its run", () => {
  const dead = { assignees: ["Dead"], labels: ["driving"] };
  const s = state({
    issues: [issue(5, dead)],
    silent: new Map([["dead", null]]),
    contested: new Map([[5, new Set(["dead"])]]),
  });
  assert.deepEqual(startedNumbers(s), [5]);
  const won = state({
    terminals: [finishedDeps, term("t1", 5, "working")],
    ends: ends(end(5)),
    issues: [issue(5, { assignees: [ME], labels: ["driving"] })],
    contested: s.contested,
  });
  assert.deepEqual(roundOf(won).judged.at(-1)?.outcome, "going");
  assert.deepEqual(standingsOf(won), { 5: "running" });
  const named = { ...s, contested: new Map([[5, new Set([ME])]]) };
  assert.deepEqual(standingsOf(named), { 5: "announced" });
  assert.deepEqual(startedNumbers(named), []);
});

const TAKEN_LABELS: readonly (readonly string[])[] = [["doing"], ["driving", "doing"]];

test("a plain issue a person took by hand is no takeover target, no own orphan and no start", () => {
  for (const labels of TAKEN_LABELS) {
    const s = state({
      runs: 5,
      issues: [
        files(5, ["src/a.ts"], { assignees: ["Dead"], labels }),
        files(6, ["src/b.ts"], { assignees: [ME], labels }),
        files(7, ["src/c.ts"], { labels }),
        files(8, ["src/a.ts"]),
        files(9, ["src/b.ts"]),
        files(10, ["src/c.ts"]),
      ],
      silent: new Map([["dead", null]]),
    });
    assert.deepEqual(standingsOf(s), {
      5: "elsewhere",
      6: "person",
      7: "person",
      8: "free",
      9: "free",
      10: "free",
    });
    assert.deepEqual(startedNumbers(s), []);
    assert.deepEqual(
      waitsOf(s, new Map()).filter((w) => w.why === "taken"),
      [
        { why: "taken", url: `${URL}/6`, prs: [] },
        { why: "taken", url: `${URL}/7`, prs: [] },
      ],
    );
  }
});

test("a run on an issue a person took by hand is superseded, or finished when its done report came after the close", () => {
  const none = new Set<string>();
  for (const labels of TAKEN_LABELS) {
    const outcome = (t: DriveTerminal, closedAtMs: number | null = null) =>
      outcomeOf(t, { ...end(5, closedAtMs), labels }, none, ME, NO_ISSUE);
    for (const status of ["working", "idle", "blocked", "error", "done", null] as const) {
      assert.equal(outcome(run("t1", 5, status)), "superseded", String(status));
    }
    assert.equal(outcome(term("t1", 5, null, { live: false })), "superseded");
    assert.equal(outcome(term("t1", 5, "done", { statusMs: 200 }), 100), "finished");
  }
  const s = state({
    terminals: [finishedDeps, run("t1", 5, "working")],
    ends: ends({ ...end(5), labels: ["driving", "doing"] }),
    issues: [issue(5, { assignees: [ME], labels: ["driving", "doing"] }), issue(6)],
  });
  assert.deepEqual(standingsOf(s), { 5: "person", 6: "free" });
  assert.equal(roundOf(s).free, 2);
  assert.deepEqual(startedNumbers(s), [6]);
});

test("the sweep takes driving only off an open plain issue taken by hand that carries both labels", () => {
  const s = state({
    issues: [
      issue(5, { labels: ["doing"] }),
      issue(6, { labels: ["driving"] }),
      issue(7, { labels: ["driving", "doing"] }),
      issue(8, { labels: ["ask", "driving", "doing"], inSet: false, hold: true }),
      issue(9, { labels: ["project", "driving", "doing"], project: true }),
      issue(10),
    ],
  });
  assert.deepEqual([...roundOf(s).takenByHand], [7, 8]);
});

test("a run on a parent labelled doing and driving goes on, and such an own orphan starts again", () => {
  const labels = ["project", "doing", "driving"];
  const parent = issue(5, { project: true, assignees: [ME], labels });
  const going = state({
    terminals: [finishedDeps, term("t1", 5, "working", { kind: "pj-auto" })],
    ends: ends({ ...end(5), labels }),
    issues: [parent],
  });
  assert.equal(roundOf(going).judged.at(-1)?.outcome, "going");
  assert.deepEqual(standingsOf(going), { 5: "running" });
  const orphan = { ...going, terminals: [finishedDeps] };
  assert.deepEqual(standingsOf(orphan), { 5: "orphan" });
  assert.deepEqual(startedNumbers(orphan, new Map([[5, next("issue", "ready", [6])]])), [5]);
});

test("a released issue is neither a candidate nor an own orphan in that round", () => {
  const s = state({
    terminals: [finishedDeps, term("t1", 5, null, { live: false })],
    ends: ends(end(5)),
    issues: [issue(5, { assignees: [ME], labels: ["driving"] })],
  });
  const round = roundOf(s);
  assert.equal(round.judged[1]?.outcome, "released");
  assert.deepEqual(standingsOf(s), { 5: "released" });
  assert.deepEqual(candidatesOf(s, round), []);
  assert.deepEqual(startedNumbers(s), []);
});

test("an own issue with ask and driving that no terminal runs is a return under way: it is out while ask is there, and an orphan after", () => {
  const returned = { inSet: false, hold: true, assignees: ["Me"], labels: ["ask", "driving"] };
  const s = state({
    terminals: [finishedDeps, term("t1", 6, "blocked"), term("t2", 7, null, { live: false })],
    ends: ends(end(6), end(7)),
    issues: [issue(5, returned), issue(6, returned), issue(7, returned)],
  });
  assert.deepEqual(standingsOf(s), { 5: "out", 6: "running", 7: "released" });
  assert.deepEqual(startedNumbers(s), []);
  const answered = state({ issues: [issue(5, { assignees: ["Me"], labels: ["driving"] })] });
  assert.deepEqual(standingsOf(answered), { 5: "orphan" });
  assert.deepEqual(startedNumbers(answered), [5]);
});

const DRIVEN = { assignees: ["Me"], labels: ["driving"] } as const;

const NOBODY: Holds = {
  login: ME,
  running: new Set(),
  released: new Set(),
  silent: new Map([
    ["dead", null],
    ["giving", 5],
  ]),
  contested: new Map(),
};

const STANDINGS: readonly (readonly [string, Standing, Partial<OpenIssue>, Partial<Holds>])[] = [
  [
    "a run of this clone",
    "running",
    { inSet: false },
    { running: new Set([5]), released: new Set([5]) },
  ],
  ["a tab closed by hand", "released", { ...DRIVEN, inSet: false }, { released: new Set([5]) }],
  ["outside the set", "out", { ...DRIVEN, inSet: false }, {}],
  ["a live machine", "elsewhere", { assignees: ["rival"], labels: ["driving"] }, {}],
  ["a live machine beside this login", "elsewhere", { ...DRIVEN, assignees: ["Me", "rival"] }, {}],
  ["a silent assignee without driving", "elsewhere", { assignees: ["Dead"] }, {}],
  [
    "a silent assignee with doing",
    "elsewhere",
    { assignees: ["Dead"], labels: ["driving", "doing"] },
    {},
  ],
  [
    "a silent machine that gives it back",
    "elsewhere",
    { assignees: ["giving"], labels: ["driving"] },
    {},
  ],
  ["doing with nobody assigned", "person", { labels: ["doing"] }, {}],
  ["doing under this login", "person", { ...DRIVEN, labels: ["driving", "doing"] }, {}],
  ["taken from this login", "announced", DRIVEN, { contested: new Map([[5, new Set([ME])]]) }],
  [
    "announced while nobody is assigned",
    "announced",
    {},
    { contested: new Map([[5, new Set(["dead"])]]) },
  ],
  ["nobody", "free", {}, {}],
  ["nobody, with driving", "free", { labels: ["driving"] }, {}],
  ["a silent machine", "silent", { assignees: ["Dead"], labels: ["driving"] }, {}],
  ["this login with driving", "orphan", DRIVEN, {}],
  [
    "this login and a silent one with driving",
    "orphan",
    { ...DRIVEN, assignees: ["dead", "Me"] },
    {},
  ],
  [
    "a parent with doing and driving",
    "orphan",
    { ...DRIVEN, project: true, labels: ["doing", "driving"] },
    {},
  ],
  ["this login without driving", "person", { assignees: ["Me"] }, {}],
];

for (const [name, standing, more, holds] of STANDINGS) {
  test(`standingOf ${name} is ${standing}`, () => {
    assert.equal(standingOf(issue(5, more), { ...NOBODY, ...holds }), standing);
  });
}

test("depsPhase is going while depsLocked", () => {
  for (const issues of [[issue(5, { record: null }), issue(6)], [issue(6)]]) {
    const planned = plan(state({ terminals: [], issues, depsLocked: true }), new Map());
    assert.equal(planned.round.deps, "going");
    assert.deepEqual([...planned.starts, ...planned.shared], []);
  }
  const free = state({ terminals: [], issues: [issue(5, { record: null }), issue(6)] });
  assert.deepEqual(plan(free, new Map()).starts, [{ kind: "deps", issue: null, url: null }]);
});

test("an idle ex-deps tab with no live lock holds no pick", () => {
  const s = state({
    terminals: [term("td", null, "idle")],
    shown: new Set(["td"]),
    issues: [issue(5), issue(6)],
  });
  const round = roundOf(s);
  assert.equal(round.judged[0]?.outcome, "finished");
  assert.equal(round.deps, "pick");
  assert.deepEqual(startedNumbers(s), [5, 6]);
});

test("ex-deps starts for a stale issue tried 0 times or once, not twice, and again once its text changed", () => {
  const stale = issue(5, { record: null });
  const phase = (s: TickState) => plan(s, new Map()).round.deps;
  const fresh = state({ terminals: [], issues: [issue(6)] });
  assert.equal(phase(fresh), "pick");
  assert.deepEqual(startedNumbers(fresh), [6]);
  const s = state({ terminals: [], issues: [stale, issue(6)] });
  assert.equal(phase(s), "start");
  assert.deepEqual(plan(s, new Map()).starts, [{ kind: "deps", issue: null, url: null }]);
  assert.equal(phase({ ...s, tries: tried(1, stale) }), "start");
  for (const tries of [2, 3]) {
    const over = { ...s, tries: tried(tries, stale) };
    assert.equal(phase(over), "pick");
    assert.deepEqual(startedNumbers(over), [6]);
  }
  const edited = { ...stale, fingerprint: "edited" };
  assert.equal(phase({ ...s, issues: [edited], tries: tried(2, stale) }), "start");
  const second = issue(7, { record: null });
  assert.equal(phase({ ...s, issues: [stale, second], tries: tried(2, stale) }), "start");
});

test("the round that closes an ex-deps terminal picks and starts no other ex-deps", () => {
  const stale = issue(5, { record: null });
  for (const deps of [
    term("td", null, "done"),
    term("td", null, "blocked"),
    term("td", null, null, { live: false }),
  ]) {
    const s = state({ terminals: [deps], issues: [stale, issue(6)] });
    assert.equal(roundOf(s).deps, "pick");
    assert.deepEqual(plan(s, new Map()).starts, []);
    assert.deepEqual(startedNumbers(s), [6]);
    assert.equal(roundOf({ ...s, terminals: [] }).deps, "start");
  }
});

test("flow 5: of three issues where the middle one conflicts with both others, the outer two start together", () => {
  const s = state({
    runs: 3,
    issues: [files(5, ["a.ts"]), files(6, ["a.ts", "b.ts"]), files(7, ["b.ts"])],
  });
  assert.deepEqual(startedNumbers(s), [5, 7]);
});

const parent = (number: number, more: Partial<OpenIssue> = {}): OpenIssue =>
  files(number, ["src/x.ts"], { project: true, started: true, labels: ["project"], ...more });

const READY: NextRead = next("issue", "");

test("flow 6: a started parent that waits on the user holds back a conflicting new issue and not a conflicting started parent", () => {
  const plainOne = files(5, ["src/x.ts"]);
  const nexts = new Map<number, NextRead>([
    [8, next("user", "held")],
    [9, READY],
  ]);
  const returned = parent(8, { inSet: false, hold: true, labels: ["project", "ask"] });
  for (const waiting of [parent(8), returned]) {
    const alone = state({ runs: 3, issues: [plainOne, waiting, files(6, ["src/y.ts"])] });
    assert.deepEqual(startedNumbers(alone, nexts), [6]);
    const beside = state({ runs: 3, issues: [plainOne, waiting, parent(9)] });
    assert.deepEqual(startedNumbers(beside, nexts), [9]);
  }
  const answered = state({ runs: 3, issues: [plainOne, parent(8)] });
  assert.deepEqual(startedNumbers(answered, new Map([[8, READY]])), [8]);
});

test("a begun issue that cannot start now holds back a conflicting new issue, and one worked on outside the set holds back every one", () => {
  const started = (begun: OpenIssue, more: Partial<TickState> = {}) =>
    startedNumbers(
      state({ runs: 3, issues: [files(5, ["src/x.ts"]), begun, parent(9)], ...more }),
      new Map([
        [8, READY],
        [9, READY],
      ]),
    );
  const blocked = { blockedBy: [99] };
  const silent = { silent: new Map([["gone", null]]) };
  const driven = { assignees: ["gone"], labels: ["driving"] };
  assert.deepEqual(started(files(8, ["src/x.ts"], { ...driven, ...blocked }), silent), [9]);
  assert.deepEqual(started(files(8, ["src/x.ts"], driven), silent), [8]);
  assert.deepEqual(started(parent(8, blocked)), [9]);
  const labelled = { started: false, labels: ["project", "doing"], ...blocked };
  assert.deepEqual(started(parent(8, labelled)), [9]);
  const outside = { inSet: false, hold: true };
  for (const working of [
    files(8, ["src/x.ts"], { ...outside, assignees: ["other"], labels: ["ask", "driving"] }),
    files(8, ["src/x.ts"], { ...outside, labels: ["ask", "doing"] }),
    parent(8, { ...outside, labels: ["project", "ask", "doing"] }),
  ]) {
    assert.deepEqual(started(working), []);
  }
  const idle = files(8, ["src/x.ts"], { ...outside, labels: ["ask"] });
  assert.deepEqual(started({ ...idle, labels: ["ask", "driving"] }), [9]);
  assert.deepEqual(startedNumbers(state({ issues: [files(5, ["src/x.ts"]), idle] })), [5]);
  const sub = { ...idle, inProject: true, labels: ["doing"], assignees: ["other"] };
  assert.deepEqual(startedNumbers(state({ issues: [files(5, ["src/x.ts"]), sub] })), [5]);
});

test("the begun issues are shared before the new ones, ties by number, under one limit", () => {
  const gone = { assignees: ["gone"], labels: ["driving"] };
  const s = state({
    runs: 3,
    silent: new Map([["gone", null]]),
    issues: [
      files(5, ["a"]),
      files(6, ["b"]),
      files(7, ["c"], gone),
      files(8, ["d"], { project: true, started: true }),
    ],
  });
  assert.deepEqual(startedNumbers(s, new Map([[8, READY]])), [7, 8, 5]);
  assert.deepEqual(startedNumbers({ ...s, runs: 1 }, new Map([[8, READY]])), [7]);
});

test("own orphans start first and are never shared", () => {
  const mine = { assignees: [ME], labels: ["driving"] };
  const s = state({
    runs: 2,
    issues: [
      files(5, ["src/a.ts"]),
      files(6, ["src/b.ts"]),
      files(7, ["src/c.ts"], mine),
      files(8, ["src/a.ts"], mine),
    ],
    others: [{ login: "other", free: 2, weekly: null }],
  });
  const both = plan(s, new Map());
  assert.deepEqual(
    both.starts.map((start) => start.issue),
    [7, 8],
  );
  assert.deepEqual(both.shared, []);
  const more = plan({ ...s, runs: 3 }, new Map());
  assert.deepEqual(
    more.starts.map((start) => start.issue),
    [7, 8],
  );
  assert.deepEqual(
    more.shared.map((start) => start.issue),
    [6],
  );
  const one = plan({ ...s, runs: 1 }, new Map());
  assert.deepEqual(
    one.starts.map((start) => start.issue),
    [7],
  );
  assert.deepEqual(one.shared, []);
});

test("the shared issues reach as far as the free slots of every candidate", () => {
  const s = state({
    runs: 1,
    issues: [5, 6, 7, 8, 9].map((n) => issue(n)),
    others: [
      { login: "a", free: 2, weekly: null },
      { login: "b", free: 1, weekly: null },
    ],
    passed: new Map([
      [6, 1],
      [4, 2],
    ]),
  });
  const planned = plan(s, new Map());
  assert.deepEqual(planned.starts, []);
  assert.deepEqual(
    planned.shared.map((start) => start.issue),
    [5, 6, 7, 8],
  );
  assert.equal(planned.idle, false);
  assert.deepEqual(planned.passed, new Map([[6, 1]]));
  const alone = plan({ ...s, others: [] }, new Map());
  assert.deepEqual(
    alone.shared.map((start) => start.issue),
    [5],
  );
  const busy = plan(
    {
      ...s,
      terminals: [finishedDeps, term("t1", 4, "working")],
      ends: ends(end(4)),
      issues: [...s.issues, issue(4)],
    },
    new Map(),
  );
  assert.deepEqual(busy.shared, []);
});

const HUB = files(1, ["a", "b", "c"]);

const SPOKES = [files(2, ["a"]), files(3, ["b"]), files(4, ["c"])];

const LONG_AGO = T0 - OVERTAKEN_LIMIT_MS;

test("an issue that conflicts with three others lets the three start instead", () => {
  const s = state({ runs: 4, issues: [HUB, ...SPOKES] });
  assert.deepEqual(startedNumbers(s), [2, 3, 4]);
  assert.deepEqual(plan(s, new Map()).unpicked, [1]);
});

test("the conflicts are counted again after each issue taken, and ties go by number", () => {
  const issues = [
    files(3, ["t"]),
    files(4, ["m"]),
    files(5, ["a"]),
    files(6, ["a", "m"]),
    files(7, ["m"]),
    files(8, ["t"]),
    files(9, ["t"]),
  ];
  assert.deepEqual(startedNumbers(state({ runs: 2, issues })), [5, 4]);
  const apart = [files(9, ["x"]), files(7, ["y"]), files(8, ["z"]), files(6, [])];
  assert.deepEqual(startedNumbers(state({ runs: 3, issues: apart })), [6, 7, 8]);
});

test("an issue overtaken 12 hours ago goes first, and one overtaken a moment later does not", () => {
  const hubSince = (sinceMs: number) =>
    startedNumbers(
      state({ runs: 4, issues: [HUB, ...SPOKES], overtaken: new Map([[1, sinceMs]]) }),
    );
  assert.deepEqual(hubSince(LONG_AGO), [1]);
  assert.deepEqual(hubSince(LONG_AGO + 1), [2, 3, 4]);
  const two = (sinceFive: number, sinceSix: number) =>
    startedNumbers(
      state({
        issues: [files(4, []), files(5, ["x"]), files(6, ["y"])],
        overtaken: new Map([
          [6, sinceSix],
          [5, sinceFive],
        ]),
      }),
    );
  assert.deepEqual(two(LONG_AGO, LONG_AGO - 1), [6, 5]);
  assert.deepEqual(two(LONG_AGO, LONG_AGO), [5, 6]);
});

test("an overdue issue keeps its place behind a drive's run, and not behind a person's work, a waiting project or another overdue issue", () => {
  const overdue = new Map([[1, LONG_AGO]]);
  const behind = (
    holder: OpenIssue,
    more: Partial<TickState> = {},
    nexts: ReadonlyMap<number, NextRead> = new Map(),
  ) =>
    startedNumbers(
      state({
        runs: 6,
        issues: [HUB, holder, files(3, ["b"]), files(4, ["c"]), files(5, ["z"])],
        overtaken: overdue,
        ...more,
      }),
      nexts,
    );
  const driven = { assignees: [ME], labels: ["driving"] };
  const running = {
    terminals: [finishedDeps, term("t1", 2, "working")],
    ends: ends(end(2)),
  };
  assert.deepEqual(behind(files(2, ["a"], driven), running), [5]);
  assert.deepEqual(behind(files(2, ["a"], { assignees: ["other"], labels: ["driving"] })), [5]);
  assert.deepEqual(behind(files(2, ["a"], { assignees: [ME], labels: ["doing"] })), [3, 4, 5]);
  const halfway = { assignees: [ME], labels: ["ask", "driving"], inSet: false, hold: true };
  assert.deepEqual(behind(files(2, ["a"], halfway)), [3, 4, 5]);
  const waiting = files(2, ["a"], { project: true, started: true, labels: ["project"] });
  assert.deepEqual(behind(waiting, {}, new Map([[2, next("user", "held")]])), [3, 4, 5]);
  const second = state({
    runs: 6,
    ...running,
    issues: [
      files(1, ["a", "b"]),
      files(2, ["a"], driven),
      files(3, ["b"]),
      files(4, ["c"]),
      files(6, ["a", "b", "c"]),
    ],
    overtaken: new Map([
      [1, LONG_AGO - 1],
      [6, LONG_AGO],
    ]),
  });
  assert.deepEqual(startedNumbers(second), [4]);
});

test("an issue that keeps being passed over starts", () => {
  const HOUR_MS = 60 * 60_000;
  const RUN_HOURS = 2;
  type Run = { readonly issue: OpenIssue; readonly startedAt: number };
  const hub = files(1, ["hub/"]);
  const hubStartsAt = (hours: number, remembers: boolean): number | null => {
    let runs: readonly Run[] = [];
    let waiting: readonly OpenIssue[] = [hub, files(2, ["hub/2"])];
    let overtaken: ReadonlyMap<number, number> = new Map();
    for (let hour = 0; hour < hours; hour += 1) {
      const nowMs = T0 + hour * HOUR_MS;
      waiting = [...waiting, files(hour + 3, [`hub/${hour + 3}`])];
      runs = runs.filter((r) => hour - r.startedAt < RUN_HOURS);
      const planned = plan(
        state({
          runs: hour === 0 ? 1 : 2,
          nowMs,
          overtaken,
          issues: [
            ...waiting,
            ...runs.map((r) => ({ ...r.issue, assignees: [ME], labels: ["driving"] })),
          ],
          terminals: [
            finishedDeps,
            ...runs.map((r) => term(`t${r.issue.number}`, r.issue.number, "working")),
          ],
          ends: ends(...runs.map((r) => end(r.issue.number))),
        }),
        new Map(),
      );
      const started = planned.shared.map((start) => start.issue);
      if (started.includes(hub.number)) {
        return hour;
      }
      overtaken = remembers ? overtakenAfter(planned, started, [], nowMs) : new Map();
      runs = [
        ...runs,
        ...waiting
          .filter((i) => started.includes(i.number))
          .map((i) => ({ issue: i, startedAt: hour })),
      ];
      waiting = waiting.filter((i) => !started.includes(i.number));
    }
    return null;
  };
  const startedAt = hubStartsAt(100, true);
  assert.ok(
    startedAt !== null && startedAt * HOUR_MS <= OVERTAKEN_LIMIT_MS + RUN_HOURS * HOUR_MS,
    `the hub started at hour ${startedAt}`,
  );
  assert.equal(hubStartsAt(100, false), null);
});

const failedClaims = (...issues: readonly number[]): TickState["unstarted"] =>
  new Map(issues.map((n) => [n, `error of ${n}`] as const));

test("a failed claim stays until it is tried again or its issue can start no more", () => {
  const s = state({
    runs: 0,
    issues: [
      files(1, ["a"]),
      files(2, ["a"]),
      files(3, ["a"], { blockedBy: [99] }),
      files(4, ["a"], { labels: ["doing"] }),
      files(5, ["a"], { assignees: ["rival"] }),
      files(6, ["a"], { record: null }),
    ],
    unstarted: failedClaims(1, 2, 3, 4, 5, 6, 99),
  });
  const planned = plan(s, new Map());
  assert.deepEqual(stillUnstarted(s, planned, new Set([2])), failedClaims(1, 6));
});

test("an issue whose lost run could not be closed is not picked, and holds its files", () => {
  const of = (unclosed: readonly number[]): readonly number[] =>
    plan(
      state({
        issues: [files(1, ["a"]), files(2, ["a"]), files(3, ["b"])],
        unclosed: new Set(unclosed),
      }),
      new Map(),
    ).shared.map((start) => start.issue);
  assert.deepEqual(of([]), [3, 1]);
  assert.deepEqual(of([1]), [3]);
});

test("unstartedOf reads what unstartedLine writes, and nothing from other text", () => {
  const of = (text: string): ReadonlyMap<number, string> =>
    unstartedOf({ address: "t1", created_ms: 1, labels: { [UNSTARTED_LABEL]: text } });
  assert.deepEqual(of(unstartedLine(failedClaims(5, 12))), failedClaims(5, 12));
  assert.equal(unstartedLine(new Map()), "");
  for (const text of ["", "x", "null", "5", '{"x":"e","7":1}']) {
    assert.deepEqual(of(text), new Map(), text);
  }
});

test("plan adds a slot for each ready issue whose claim failed, and none while no slot is free", () => {
  const of = (more: Partial<TickState>): readonly [number, readonly number[]] => {
    const planned = plan(
      state({
        runs: 1,
        issues: [
          files(1, ["a"]),
          files(2, ["b"]),
          files(3, ["c"]),
          files(4, ["d"], { blockedBy: [99] }),
        ],
        ...more,
      }),
      new Map(),
    );
    return [planned.slots, planned.shared.map((start) => start.issue)];
  };
  assert.deepEqual(of({}), [1, [1]]);
  assert.deepEqual(of({ unstarted: failedClaims(1) }), [2, [1, 2]]);
  assert.deepEqual(of({ unstarted: failedClaims(1, 2) }), [3, [1, 2, 3]]);
  assert.deepEqual(of({ unstarted: failedClaims(4, 99) }), [1, [1]]);
  assert.deepEqual(of({ runs: 0, unstarted: failedClaims(1) }), [0, []]);
});

test("overtakenAfter marks only an unpicked ready issue below the highest number started, keeps the first time and drops one that started", () => {
  const s = state({
    runs: 2,
    issues: [
      files(1, ["a", "b"]),
      files(2, ["a", "b"]),
      files(3, ["a"]),
      files(4, ["b"]),
      files(5, ["a", "b"]),
      files(6, ["c"], { blockedBy: [99] }),
      files(7, ["c"], { labels: ["doing"] }),
    ],
    overtaken: new Map([
      [2, T0 - 5],
      [3, T0 - 6],
      [6, T0 - 7],
      [7, T0 - 8],
      [99, T0 - 9],
    ]),
  });
  const planned = plan(s, new Map());
  assert.deepEqual(
    planned.shared.map((start) => start.issue),
    [3, 4],
  );
  assert.deepEqual(planned.unpicked, [1, 2, 5]);
  const kept = [
    [2, T0 - 5],
    [6, T0 - 7],
  ] as const;
  assert.deepEqual(overtakenAfter(planned, [3, 4], [], T0), new Map([[1, T0], ...kept]));
  assert.deepEqual(overtakenAfter(planned, [], [], T0), new Map([...kept, [3, T0 - 6]]));
  assert.deepEqual(overtakenAfter(planned, [4], [3], T0), new Map([[1, T0], ...kept, [3, T0 - 6]]));
  const locked = plan({ ...s, depsLocked: true }, new Map());
  assert.deepEqual(locked.unpicked, []);
  assert.deepEqual(locked.overtaken, planned.overtaken);
  assert.deepEqual(plan({ ...s, runs: 0 }, new Map()).unpicked, []);
});

test("two drives that read the same state share the same issues in the same order", () => {
  const sharedBy = (login: string, other: string, held: readonly OpenIssue[]): readonly number[] =>
    plan(
      state({
        runs: 3,
        login,
        others: [{ login: other, free: 3, weekly: null }],
        issues: [HUB, files(3, ["b"]), files(4, ["c"]), files(5, ["z"]), ...held],
        overtaken: new Map([[1, LONG_AGO]]),
      }),
      new Map(),
    ).shared.map((start) => start.issue);
  const halfway = files(8, ["a"], {
    assignees: ["ann"],
    labels: ["ask", "driving"],
    inSet: false,
    hold: true,
  });
  const orphan = files(8, ["a", "q"], { assignees: ["ann"], labels: ["driving"] });
  const third = files(9, ["q"], { assignees: ["cat"], labels: ["driving"] });
  for (const [held, expected] of [
    [[halfway], [3, 4, 5]],
    [[orphan, third], [5]],
  ] as const) {
    assert.deepEqual(sharedBy("ann", "bob", held), expected);
    assert.deepEqual(sharedBy("bob", "ann", held), expected);
  }
});

test("dashboardParentsToRead lists project parents with no free slot", () => {
  const s = state({
    runs: 1,
    terminals: [finishedDeps, term("t1", 5, "working")],
    ends: ends(end(5)),
    issues: [issue(5), issue(7, { project: true, labels: ["project"] })],
  });
  assert.equal(roundOf(s).free, 0);
  assert.deepEqual(parentsToRead(s), []);
  assert.deepEqual(dashboardParentsToRead(s), [7]);
  assert.deepEqual(dashboardWaitsOf(s, new Map([[7, next("user", "held", [8])]])), [
    { why: "project", url: `${URL}/7`, next: "user", reason: "held", issues: [`${URL}/8`] },
  ]);
});
