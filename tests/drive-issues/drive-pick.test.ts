import { test } from "node:test";
import assert from "node:assert/strict";
import {
  POLL_SECONDS,
  WAIT_TURN_SECONDS,
  waitStep,
  windowSilence,
  type HcAnswer,
  type WaitAnswer,
  type DriveTerminal,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/herdr.ts";
import {
  DEPS_STARTS_LABEL,
  depsStartsIn,
  depsStartsLine,
  FAILING_GAP_MS,
  FAILING_LABEL,
  FAILING_LIMIT_MS,
  failingStep,
  memoryOf,
  shortFingerprint,
  UNSTARTED_LABEL,
  unstartedLine,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/memory.ts";
import { givenBack } from "../../plugins/drive-issues/skills/drive/scripts/pure/claim.ts";
import {
  otherProgramOf,
  type AgentState,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/drive-terminal.ts";
import {
  candidatesOf,
  cutAtOf,
  depsStartCounted,
  holdingOf,
  judgedOf,
  LONG_WAIT_MS,
  readinessOf,
  stillUnstarted,
  outcomeOf,
  stopOf,
  plan,
  surveyOf,
  runWaitsOf,
  sharedCandidatesOf,
  startWaitOf,
  takenByHandOf,
  waitsOf,
  withStarted,
  type IssueEnd,
  type OpenIssue,
  type Readiness,
  type TickState,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/pick.ts";
import {
  standingOf,
  type Holds,
  type Standing,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/standing.ts";
import type { SkillEntry } from "../../plugins/drive-issues/scripts/pure/drive-settings.ts";
import { resolveSkill } from "../../plugins/drive-issues/skills/drive/scripts/pure/skills.ts";
import type { FileTouch } from "../../plugins/drive-issues/scripts/pure/deps-record.ts";
import {
  versionText,
  type PluginVersion,
} from "../../plugins/drive-issues/scripts/pure/version.ts";
import { wayOf } from "../../plugins/drive-issues/skills/drive/scripts/pure/give-back.ts";
import {
  reportKeyOf,
  type GoodReport,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/report.ts";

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
  kind: issue === null ? "deps" : "run",
  issue,
  skill: null,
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

test("waitStep ends a wait with by news, held and poll", () => {
  assert.deepEqual(waitStep([said("empty"), said("news")], 0, 10_000), {
    status: "woke",
    by: "news",
  });
  assert.deepEqual(waitStep([said("timeout", 10)], 0, 10_000), { status: "woke", by: "held" });
  assert.deepEqual(waitStep([said("timeout", POLL_SECONDS)], 0, 3_600_000), {
    status: "woke",
    by: "poll",
  });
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
  assert.equal(givenBack(issue), true);
  assert.equal(givenBack({ ...issue, open: false }), false);
  assert.equal(givenBack({ ...issue, assignees: [ME] }), false);
  assert.equal(givenBack({ ...issue, labels: ["driving"] }), false);
  assert.equal(givenBack({ ...issue, labels: ["ask", "doing"] }), false);
  assert.equal(givenBack({ ...issue, labels: ["planned", "ask", "doing"] }), false);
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

test("failingStep starts anew after a gap over FAILING_GAP_MS, measured to the tick's start", () => {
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

test("memoryOf reads the failing label failingStep's value was written to, and null from anything else", () => {
  const failing = { since: isoAt(0), last: isoAt(1), error: 'a "b"\nc' };
  const of = (labels: Readonly<Record<string, string>>) => memoryOf({ labels }).failing;
  assert.deepEqual(of({ [FAILING_LABEL]: JSON.stringify(failing) }), failing);
  assert.equal(of({}), null);
  for (const text of ["x", "null", "{}", JSON.stringify({ ...failing, last: "soon" })]) {
    assert.equal(of({ [FAILING_LABEL]: text }), null, text);
  }
});

const SHOWN = { number: 50, url: `${URL}/50` };

const UNMOVED = {
  version: "0.2.0",
  needs: null,
  movesTo: null,
  moved: null,
  holding: [],
  missingSkills: [],
  marks: null,
} as const;

const idleReport = (since: string, merged: readonly number[]): GoodReport => ({
  status: "idle",
  ...UNMOVED,
  runs: 2,
  free: 1,
  startWait: null,
  started: [],
  closed: [],
  returned: [],
  superseded: [],
  cut: [],
  ambiguous: [],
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
    })),
    waits: [],
  },
});

const heldReport = (more: Partial<Record<string, unknown>> = {}): GoodReport =>
  ({
    status: "held",
    ...UNMOVED,
    runs: 2,
    keep: 10,
    reason: "usage",
    until: "2026-12-18T14:01:00+09:00",
    fiveHour: { usedPercent: 95 },
    sevenDay: { usedPercent: 40 },
    closed: [],
    returned: [],
    superseded: [],
    cut: [],
    ambiguous: [],
    letGo: [],
    failed: [],
    going: [],
    dashboard: SHOWN,
    ...more,
  }) as GoodReport;

const LISTED = { kind: "run", issue: 5, url: `${URL}/5`, skill: null, terminal: "t3" } as const;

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
        cut: [LISTED],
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
    ...UNMOVED,
    runs: 2,
    free: 1,
    startWait: null,
    started: [],
    left: left.map((issue) => ({ issue, url: `${URL}/${issue}`, to: "you" })),
    closed: [],
    returned: [],
    superseded: [],
    cut: [],
    ambiguous: [],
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
  cutAtMs: null,
  stopComment: null,
});

const issue = (number: number, more: Partial<OpenIssue> = {}): OpenIssue => ({
  number,
  title: `Issue ${number}`,
  url: `${URL}/${number}`,
  labels: [],
  assignees: [],
  inSet: true,
  hold: false,
  blockedBy: [],
  fingerprint: `f${number}`,
  record: { fingerprint: `f${number}`, files: [] },
  designed: null,
  cut: false,
  ...more,
});

const tried = (tries: number, ...issues: readonly OpenIssue[]): TickState["tries"] =>
  new Map(
    issues.map(({ number, fingerprint }) => [number, { number, fingerprint, tries }] as const),
  );

const OWN: PluginVersion = { version: "0.2.0", released: true };

const OLDER: PluginVersion = { version: "0.1.0", released: true };

const startedFor = (starts: number, ...issues: readonly OpenIssue[]): TickState["depsStarts"] =>
  depsStartsIn(
    memoryOf({
      labels: {
        [DEPS_STARTS_LABEL]: depsStartsLine({
          version: versionText(OWN),
          starts: tried(
            starts,
            ...issues.map((i) => ({ ...i, fingerprint: shortFingerprint(i.fingerprint) })),
          ),
        }),
      },
    }).depsStarts,
    OWN,
  );

const finishedDeps = term("td", null, "done");

const state = (more: Partial<TickState> = {}): TickState => ({
  runs: 2,
  terminals: [finishedDeps],
  ends: new Map(),
  shown: new Set(),
  issues: [],
  tries: new Map(),
  depsStarts: new Map(),
  version: OWN,
  depsVersion: OWN,
  behind: false,
  stopping: false,
  login: ME,
  silent: new Map(),
  depsLocked: false,
  others: [],
  passed: new Map(),
  contested: new Map(),
  settledFiles: [],
  skills: [
    { label: "ex-workflow", skill: "annetaan:ex-workflow", args: "", for: "Any", default: true },
  ],
  installedSkills: new Set(["annetaan:ex-workflow"]),
  readySince: new Map(),
  unstarted: new Map(),
  unclosed: new Set(),
  nowMs: T0,
  ...more,
});

const standingsOf = (s: TickState): Readonly<Record<number, Standing>> =>
  Object.fromEntries(surveyOf(s).standings);

const ends = (...list: readonly IssueEnd[]): ReadonlyMap<number, IssueEnd> =>
  new Map(list.map((e) => [e.number, e]));

const plannedRuns = (s: TickState) => {
  const { starts, shared } = plan(s);
  return [...starts, ...shared];
};

const startedNumbers = (s: TickState) => plannedRuns(s).map((start) => start.issue);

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
    surveyOf(s).judged.map((j) => j.outcome),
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

test("a blocked, errored, ended or exited run is judged by its outcome alone and holds its issue in the tick", () => {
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
    const survey = surveyOf(s);
    assert.equal(survey.judged[1]?.outcome, outcome);
    assert.deepEqual(standingsOf(s), { 5: "running", 6: "free" }, outcome);
    assert.deepEqual(startedNumbers(s), [6], outcome);
  }
});

test("an issue labelled doing is taken and never startable", () => {
  const s = state({
    issues: [issue(5, { labels: ["doing"] }), issue(6)],
    ends: ends({
      ...end(5),
      prs: [{ url: "https://github.com/o/r/pull/9", draft: true, state: "OPEN" }],
    }),
  });
  assert.deepEqual(startedNumbers(s), [6]);
  assert.deepEqual(
    waitsOf(s, surveyOf(s)).filter((w) => w.why === "taken"),
    [
      {
        why: "taken",
        url: `${URL}/5`,
        prs: [{ url: "https://github.com/o/r/pull/9", draft: true, state: "OPEN" }],
      },
    ],
  );
  const taken = state({ issues: [issue(7, { labels: ["doing", "planned"] })] });
  assert.deepEqual(startedNumbers(taken), []);
  assert.deepEqual(waitsOf(taken, surveyOf(taken)), [{ why: "taken", url: `${URL}/7`, prs: [] }]);
  const beside = [files(5, ["src/x.ts"], { labels: ["doing"] }), files(6, ["src/x.ts"])];
  assert.deepEqual(startedNumbers(state({ issues: beside })), []);
});

const PLANNED = { labels: ["planned"] };

test("a planned issue is picked by the rules of every issue: its workflow run starts, a blocker, a conflict or an older issue keeps it back", () => {
  assert.deepEqual(plannedRuns(state({ issues: [issue(7, PLANNED)] })), [
    { kind: "run", issue: 7, url: `${URL}/7`, skill: "annetaan:ex-workflow", args: "" },
  ]);
  const blocked = issue(7, { ...PLANNED, blockedBy: [99] });
  assert.deepEqual(startedNumbers(state({ issues: [blocked] })), []);
  const conflicting = [files(5, ["src/x.ts"]), files(7, ["src/x.ts"], PLANNED)];
  assert.deepEqual(startedNumbers(state({ issues: conflicting })), [5]);
  const older = [issue(5), issue(6), issue(7, PLANNED)];
  assert.deepEqual(startedNumbers(state({ runs: 2, issues: older })), [5, 6]);
  const unjudged = state({ issues: [issue(7, { ...PLANNED, record: null })] });
  assert.deepEqual(startedNumbers(unjudged), []);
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
  assert.equal(surveyOf(going).free, 2);
  assert.deepEqual(startedNumbers(going), [5, 6]);
  const depsGoing = state({ runs: 2, terminals: [term("td", null, "working")], issues });
  assert.equal(surveyOf(depsGoing).free, 2);
  const full = state({
    runs: 1,
    terminals: [term("t1", 1, "idle")],
    ends: ends(end(1)),
    issues,
  });
  assert.equal(surveyOf(full).free, 0);
  assert.deepEqual(plannedRuns(full), []);
});

test("no run starts in a tick while its deps run goes", () => {
  const issues = [issue(5), issue(6)];
  for (const status of ["working", null] as const) {
    assert.deepEqual(plannedRuns(state({ terminals: [term("td", null, status)], issues })), []);
  }
  assert.deepEqual(startedNumbers(state({ issues })), [5, 6]);
});

test("the drive is idle only when no terminal is going and nothing can start", () => {
  assert.equal(plan(state({ issues: [] })).idle, true);
  assert.equal(plan(state({ issues: [issue(5)] })).idle, false);
  assert.equal(plan(state({ terminals: [], issues: [issue(5, { record: null })] })).idle, false);
  assert.equal(
    plan(state({ terminals: [finishedDeps, term("t1", 1, "working")], ends: ends(end(1)) })).idle,
    false,
  );
  assert.equal(
    plan(
      state({
        terminals: [finishedDeps, term("t1", 1, "blocked")],
        ends: ends(end(1)),
        issues: [issue(1)],
      }),
    ).idle,
    true,
  );
  assert.equal(plan(state({ terminals: [term("td", null, "blocked")] })).idle, true);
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
      const survey = surveyOf(s);
      assert.equal(survey.judged[0]?.outcome, "finished");
      assert.equal(survey.deps, "pick");
      assert.deepEqual(
        candidatesOf(s, survey).map((i) => i.number),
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
    waitsOf(s, surveyOf(s)).filter((w) => w.why === "unjudged"),
    [{ why: "unjudged", issues: [`${URL}/5`, `${URL}/7`], unlabelled: [] }],
  );
  const running = term("t1", 7, "working");
  const held = surveyOf(
    state({
      terminals: [term("td", null, "done"), running],
      ends: ends(end(7)),
      issues: [issue(7, { fingerprint: "changed" }), issue(8)],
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
    assert.equal(surveyOf(s).judged[0]?.outcome, outcome);
    assert.equal(surveyOf(s).deps, "pick");
  }
  const closed = state({ terminals: [term("td", null, null, { live: false })], issues });
  assert.equal(surveyOf(closed).judged[0]?.outcome, "finished");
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

test("an issue recorded with an unknown part of a file starts beside one with a section of it, and not beside a wide one", () => {
  const path = "README.md";
  const unknown = touching(6, [{ path, kind: "unknown" }]);
  const startedBeside = (worked: FileTouch) =>
    startedNumbers(
      state({
        terminals: [finishedDeps, term("t1", 4, "working")],
        issues: [touching(4, [worked]), unknown],
      }),
    );
  assert.deepEqual(startedBeside({ path, kind: "section", section: "One" }), [6]);
  assert.deepEqual(startedBeside({ path, kind: "wide" }), []);
});

const besideRunning = (running: OpenIssue, ...waiting: readonly OpenIssue[]) =>
  startedNumbers(
    state({
      terminals: [finishedDeps, term("t1", running.number, "working")],
      issues: [running, ...waiting],
    }),
  );

test("beside a running issue recorded wide on a file, an issue on another section waits until the design names one section", () => {
  const path = "README.md";
  const two = touching(6, [{ path, kind: "section", section: "Two" }]);
  const designed: readonly FileTouch[] = [{ path, kind: "section", section: "One" }];
  assert.deepEqual(besideRunning(files(4, [path]), two), []);
  assert.deepEqual(besideRunning(files(4, [path], { designed }), two), [6]);
});

test("an issue starts beside a running issue whose record lacks its file, and waits once the design names a conflicting touch on it", () => {
  const waiting = files(6, ["src/queue.ts"]);
  const designed: readonly FileTouch[] = [{ path: "src/queue.ts", kind: "append" }];
  assert.deepEqual(besideRunning(files(4, ["README.md"]), waiting), [6]);
  assert.deepEqual(besideRunning(files(4, ["README.md"], { designed }), waiting), []);
});

test("a candidate is compared by its own design where it has one", () => {
  const path = "README.md";
  const running = touching(4, [{ path, kind: "section", section: "One" }]);
  const designed: readonly FileTouch[] = [{ path, kind: "section", section: "Two" }];
  assert.deepEqual(besideRunning(running, files(6, [path])), []);
  assert.deepEqual(besideRunning(running, files(6, [path], { designed })), [6]);
});

test("an issue with a design and no current record does not start", () => {
  const designed: readonly FileTouch[] = [{ path: "src/a.ts", kind: "append" }];
  for (const record of [null, { fingerprint: "before", files: [] }]) {
    const unjudged = issue(6, { designed, record });
    const s = state({ issues: [unjudged], tries: tried(2, unjudged) });
    assert.equal(surveyOf(s).deps, "pick");
    assert.deepEqual(startedNumbers(s), []);
  }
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

test("with nothing going and an unheld stale issue, deps starts instead of idle, also beside a run", () => {
  const stale = issue(9, { record: null });
  const planned = plan(state({ terminals: [], issues: [stale] }));
  assert.deepEqual(planned.starts, [{ kind: "deps", issue: null, url: null }]);
  assert.equal(planned.idle, false);
  const busy = state({
    terminals: [term("t1", 4, "working")],
    ends: ends(end(4)),
    issues: [stale, files(4, [])],
  });
  assert.deepEqual(plan(busy).starts, [{ kind: "deps", issue: null, url: null }]);
  assert.equal(plan(busy).idle, false);
});

test("with nothing going and a stale issue deps tried twice, the drive goes idle and lists it unjudged", () => {
  const stale = issue(9, { record: null });
  const s = state({
    terminals: [],
    issues: [stale, issue(10, { blockedBy: [9] })],
    tries: tried(2, stale),
  });
  const planned = plan(s);
  assert.deepEqual([...planned.starts, ...planned.shared], []);
  assert.equal(planned.idle, true);
  assert.deepEqual(
    waitsOf(s, surveyOf(s)).filter((w) => w.why === "unjudged"),
    [{ why: "unjudged", issues: [`${URL}/9`], unlabelled: [] }],
  );
  const held = state({
    terminals: [finishedDeps, term("t1", 9, "blocked")],
    ends: ends(end(9)),
    issues: [stale],
  });
  assert.equal(plan(held).idle, true);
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
  assert.equal(surveyOf(s).free, 2);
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
    candidatesOf(s, surveyOf(s)).map((i) => i.number),
    [6, 7, 9],
  );
  assert.deepEqual(startedNumbers(s), [7]);
  assert.deepEqual(
    waitsOf(s, surveyOf(s)).filter((w) => w.why === "taken"),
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
    waitsOf(s, surveyOf(s)).filter((w) => w.why === "taken"),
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
    waitsOf(s, surveyOf(s)).filter((w) => w.why === "taken"),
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
    waitsOf(s, surveyOf(s)).filter((w) => w.why === "taken"),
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
  assert.equal(surveyOf(live).free, 2);
});

test("an announced issue assigned to nobody never starts, holds back its files and shows as taken", () => {
  const s = state({
    issues: [files(5, ["src/a.ts"]), files(6, ["src/a.ts"]), files(7, ["src/b.ts"])],
    contested: new Map([[5, new Set(["dead"])]]),
  });
  assert.deepEqual(standingsOf(s), { 5: "announced", 6: "free", 7: "free" });
  assert.deepEqual(startedNumbers(s), [7]);
  assert.deepEqual(
    waitsOf(s, surveyOf(s)).filter((w) => w.why === "taken"),
    [{ why: "taken", url: `${URL}/5`, prs: [] }],
  );
});

test("an issue an announcement holds back shows as taken with its pull requests, unassigned or taken from this login", () => {
  const prs = [{ url: "https://github.com/o/r/pull/9", draft: false, state: "OPEN" }] as const;
  const unassigned = state({
    ends: ends({ ...end(5), prs }),
    issues: [issue(5)],
    contested: new Map([[5, new Set(["dead"])]]),
  });
  const yielded = state({
    ends: unassigned.ends,
    issues: [issue(5, { assignees: [ME], labels: ["driving"] })],
    contested: new Map([[5, new Set([ME])]]),
  });
  for (const s of [unassigned, yielded]) {
    assert.deepEqual(startedNumbers(s), []);
    assert.deepEqual(waitsOf(s, surveyOf(s)), [{ why: "taken", url: `${URL}/5`, prs }]);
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
  assert.deepEqual(surveyOf(won).judged.at(-1)?.outcome, "going");
  assert.deepEqual(standingsOf(won), { 5: "running" });
  const named = { ...s, contested: new Map([[5, new Set([ME])]]) };
  assert.deepEqual(standingsOf(named), { 5: "announced" });
  assert.deepEqual(startedNumbers(named), []);
});

const TAKEN_LABELS: readonly (readonly string[])[] = [
  ["doing"],
  ["driving", "doing"],
  ["planned", "doing"],
  ["planned", "driving", "doing"],
];

test("an issue a person took by hand is no takeover target, no own orphan and no start", () => {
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
      waitsOf(s, surveyOf(s)).filter((w) => w.why === "taken"),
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
  assert.equal(surveyOf(s).free, 2);
  assert.deepEqual(startedNumbers(s), [6]);
});

test("the sweep takes driving only off an open issue taken by hand that carries both labels", () => {
  const s = state({
    issues: [
      issue(5, { labels: ["doing"] }),
      issue(6, { labels: ["driving"] }),
      issue(7, { labels: ["driving", "doing"] }),
      issue(8, { labels: ["ask", "driving", "doing"], inSet: false, hold: true }),
      issue(9, { labels: ["planned", "driving", "doing"] }),
      issue(10),
    ],
  });
  assert.deepEqual([...surveyOf(s).takenByHand], [7, 8, 9]);
});

const CUT_AT_MS = 1_000;

const cutEnd = (more: Partial<IssueEnd> = {}): IssueEnd => ({
  ...end(5),
  cutAtMs: CUT_AT_MS,
  ...more,
});

const STOPPED: readonly DriveTerminal[] = [
  term("t1", 5, "blocked"),
  term("t1", 5, "error"),
  term("t1", 5, "done"),
  term("t1", 5, null, { live: false }),
];

test("cutAtOf is the time of the latest planned sub-issue of the own login that carries no ask", () => {
  const part = { login: ME, createdAtMs: CUT_AT_MS, labels: ["planned"] };
  const [older, oldest] = [1, 2].map((ms) => ({ ...part, createdAtMs: CUT_AT_MS - ms }));
  assert.ok(older !== undefined && oldest !== undefined);
  for (const subIssues of [
    [oldest, older, part],
    [older, part, oldest],
    [part, oldest, older],
  ]) {
    assert.equal(cutAtOf(subIssues, ME), CUT_AT_MS);
  }
  assert.equal(cutAtOf([{ ...part, login: ME.toUpperCase() }], ME), CUT_AT_MS);
  const others = [
    { ...part, createdAtMs: CUT_AT_MS + 1, labels: ["planned", "ask"] },
    { ...part, createdAtMs: CUT_AT_MS + 1, labels: [] },
    { ...part, createdAtMs: CUT_AT_MS + 1, login: "rival" },
    { ...part, createdAtMs: CUT_AT_MS + 1, login: null },
  ];
  for (const other of others) {
    assert.equal(cutAtOf([other], ME), null);
  }
  assert.equal(cutAtOf([...others, part], ME), CUT_AT_MS);
  assert.equal(cutAtOf([], ME), null);
});

test("a run that cut its issue is cut, whether it asks, erred, is done or its session exited", () => {
  const shown = new Set(["t1"]);
  for (const t of STOPPED) {
    const s = state({
      terminals: [finishedDeps, t],
      ends: ends(cutEnd()),
      shown,
      issues: [issue(5, { assignees: [ME], labels: ["driving"], cut: true, blockedBy: [6] })],
    });
    const judged = surveyOf(s).judged[1];
    assert.equal(judged?.outcome, "cut", t.status ?? "exited");
    assert.deepEqual(standingsOf(s), { 5: "released" });
    assert.deepEqual(wayOf({ terminal: t, outcome: "cut" }, cutEnd(), shown), {
      to: "give-back",
      kind: "Release",
      run: t,
      told: "cut",
    });
  }
  assert.equal(outcomeOf(run("t1", 5, "working"), cutEnd(), shown, ME, NO_ISSUE), "going");
  const closedTab = term("t1", 5, null, { live: false });
  assert.equal(outcomeOf(closedTab, cutEnd(), new Set(), ME, NO_ISSUE), "released");
});

test("a run on an issue cut before its terminal was created is ended, not cut", () => {
  const outcomeAt = (createdMs: number) =>
    outcomeOf(term("t1", 5, "done", { createdMs }), cutEnd(), new Set(), ME, NO_ISSUE);
  assert.equal(outcomeAt(CUT_AT_MS + 1), "ended");
  assert.equal(outcomeAt(CUT_AT_MS), "cut");
});

test("a cut issue another login or a person holds is superseded, and a closed one finished", () => {
  const shown = new Set(["t1"]);
  for (const t of STOPPED) {
    for (const held of [{ assignees: ["rival"] }, { labels: ["driving", "doing"] }]) {
      assert.equal(outcomeOf(t, cutEnd(held), shown, ME, NO_ISSUE), "superseded");
    }
  }
  const closed = cutEnd({ open: false, closedAtMs: 50 });
  assert.equal(outcomeOf(run("t1", 5, "done"), closed, shown, ME, NO_ISSUE), "finished");
});

test("an issue that was cut starts only once no planned issue of it is open", () => {
  const started = (blockedBy: readonly number[]) =>
    startedNumbers(state({ issues: [files(5, ["src/x.ts"], { cut: true, blockedBy })] }));
  assert.deepEqual(started([6, 7]), []);
  assert.deepEqual(started([7]), []);
  assert.deepEqual(started([]), [5]);
});

test("a blocked orphan that was cut holds back none of its planned issues", () => {
  const started = (login: string, more: Partial<OpenIssue>) =>
    startedNumbers(
      state({
        issues: [
          files(5, ["src/x.ts"], { assignees: [login], labels: ["driving"], ...more }),
          files(6, ["src/x.ts"], { labels: ["planned"] }),
        ],
        silent: new Map([["gone", null]]),
      }),
    );
  for (const login of [ME, "gone"]) {
    assert.deepEqual(started(login, { cut: true, blockedBy: [6] }), [6], login);
    assert.deepEqual(started(login, { cut: false, blockedBy: [6] }), [], login);
    assert.deepEqual(started(login, { cut: true }), [5], login);
  }
});

test("a released issue is neither a candidate nor an own orphan in that tick", () => {
  const s = state({
    terminals: [finishedDeps, term("t1", 5, null, { live: false })],
    ends: ends(end(5)),
    issues: [issue(5, { assignees: [ME], labels: ["driving"] })],
  });
  const survey = surveyOf(s);
  assert.equal(survey.judged[1]?.outcome, "released");
  assert.deepEqual(standingsOf(s), { 5: "released" });
  assert.deepEqual(candidatesOf(s, survey), []);
  assert.deepEqual(startedNumbers(s), []);
});

test("a released issue a person took by hand holds back a conflicting issue, and one nobody took does not", () => {
  const picked = (labels: readonly string[]) =>
    startedNumbers(
      state({
        terminals: [finishedDeps, term("t1", 5, null, { live: false })],
        ends: ends({ ...end(5), labels }),
        issues: [files(5, ["a"], { assignees: [ME], labels }), files(6, ["a"])],
      }),
    );
  assert.deepEqual(picked(["driving"]), [6]);
  assert.deepEqual(picked(["driving", "doing"]), []);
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
  [
    "a silent machine's planned issue",
    "silent",
    { assignees: ["Dead"], labels: ["planned", "driving"] },
    {},
  ],
  ["this login with driving", "orphan", DRIVEN, {}],
  [
    "this login and a silent one with driving",
    "orphan",
    { ...DRIVEN, assignees: ["dead", "Me"] },
    {},
  ],
  [
    "a planned issue with doing and driving",
    "person",
    { ...DRIVEN, labels: ["planned", "doing", "driving"] },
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
    const planned = plan(state({ terminals: [], issues, depsLocked: true }));
    assert.equal(planned.survey.deps, "going");
    assert.deepEqual([...planned.starts, ...planned.shared], []);
  }
  const free = state({ terminals: [], issues: [issue(5, { record: null }), issue(6)] });
  assert.deepEqual(plan(free).starts, [{ kind: "deps", issue: null, url: null }]);
});

test("an idle deps tab with no live lock holds no pick", () => {
  const s = state({
    terminals: [term("td", null, "idle")],
    shown: new Set(["td"]),
    issues: [issue(5), issue(6)],
  });
  const survey = surveyOf(s);
  assert.equal(survey.judged[0]?.outcome, "finished");
  assert.equal(survey.deps, "pick");
  assert.deepEqual(startedNumbers(s), [5, 6]);
});

test("deps starts for a stale issue tried 0 times or once, not twice, and again once its text changed", () => {
  const stale = issue(5, { record: null });
  const phase = (s: TickState) => plan(s).survey.deps;
  const fresh = state({ terminals: [], issues: [issue(6)] });
  assert.equal(phase(fresh), "pick");
  assert.deepEqual(startedNumbers(fresh), [6]);
  const s = state({ terminals: [], issues: [stale, issue(6)] });
  assert.equal(phase(s), "start");
  assert.deepEqual(plan(s).starts, [{ kind: "deps", issue: null, url: null }]);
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

test("a text this drive started deps for 2 times starts none, and the other issues are picked", () => {
  const text = (start: string): string => `${start.repeat(12)}${"0".repeat(52)}`;
  const stale = issue(5, { fingerprint: text("a"), record: { fingerprint: "other", files: [] } });
  const s = state({ terminals: [], issues: [stale, issue(6)], depsVersion: OLDER });
  const phase = (more: Partial<TickState>) => plan({ ...s, ...more }).survey.deps;
  assert.equal(phase({ depsStarts: startedFor(1, stale) }), "start");
  for (const starts of [2, 3]) {
    const over = { ...s, depsStarts: startedFor(starts, stale) };
    assert.equal(phase(over), "pick");
    assert.deepEqual(startedNumbers(over), [6]);
    assert.deepEqual(waitsOf(over, surveyOf(over)), [
      { why: "unread", issues: [`${URL}/5`], unlabelled: [], drive: "0.2.0", deps: "0.1.0" },
    ]);
    const unversioned = { ...over, depsVersion: null };
    assert.deepEqual(waitsOf(unversioned, surveyOf(unversioned)), [
      { why: "unread", issues: [`${URL}/5`], unlabelled: [], drive: "0.2.0", deps: null },
    ]);
    const judgedTwice = { ...over, tries: tried(2, stale) };
    assert.deepEqual(waitsOf(judgedTwice, surveyOf(judgedTwice)), [
      { why: "unjudged", issues: [`${URL}/5`], unlabelled: [] },
    ]);
  }
  const depsStarts = startedFor(2, stale);
  const second = issue(7, { fingerprint: text("b"), record: null });
  assert.equal(phase({ issues: [stale, second], depsStarts }), "start");
  assert.equal(phase({ issues: [{ ...stale, fingerprint: text("c") }], depsStarts }), "start");
});

test("a start of deps counts for every issue not judged, and a count stays while its text does", () => {
  const stale = issue(5, { record: null });
  const second = issue(7, { record: null });
  const read = issue(6);
  const edited = issue(8, { fingerprint: "edited" });
  const depsStarts = tried(1, stale, read, issue(8), issue(9));
  const counted = depsStartCounted(
    { issues: [stale, second, read, edited], depsStarts },
    { stale: [stale, second, edited] },
  );
  assert.deepEqual(
    [...counted.values()].map(({ number, tries }) => [number, tries]),
    [
      [5, 2],
      [7, 1],
      [6, 1],
      [8, 1],
    ],
  );
});

test("the label of the starts is read back, and one that is missing, broken or of another version counts none", () => {
  const starts = tried(2, issue(5), issue(6));
  const line = depsStartsLine({ version: versionText(OWN), starts });
  const read = (text: string | null, own = OWN) =>
    depsStartsIn(
      memoryOf({ labels: text === null ? {} : { [DEPS_STARTS_LABEL]: text } }).depsStarts,
      own,
    );
  assert.deepEqual(read(line), starts);
  assert.deepEqual(read(line, OLDER), new Map());
  assert.deepEqual(read(line, { ...OWN, released: false }), new Map());
  for (const text of [null, "", "{", "null", "[]", '{"version":"0.2.0"}']) {
    assert.deepEqual(read(text), new Map());
  }
  const broken = { x: { fingerprint: "f", starts: 2 }, 5: null, 6: { fingerprint: "f6" } };
  assert.deepEqual(read(JSON.stringify({ version: "0.2.0", texts: broken })), new Map());
});

test("the tick that closes a deps terminal picks and starts no other deps", () => {
  const stale = issue(5, { record: null });
  for (const deps of [
    term("td", null, "done"),
    term("td", null, "blocked"),
    term("td", null, null, { live: false }),
  ]) {
    const s = state({ terminals: [deps], issues: [stale, issue(6)] });
    assert.equal(surveyOf(s).deps, "pick");
    assert.deepEqual(plan(s).starts, []);
    assert.deepEqual(startedNumbers(s), [6]);
    assert.equal(surveyOf({ ...s, terminals: [] }).deps, "start");
  }
});

test("flow 5: of three issues where the middle one conflicts with both others, the outer two start together", () => {
  const s = state({
    runs: 3,
    issues: [files(5, ["a.ts"]), files(6, ["a.ts", "b.ts"]), files(7, ["b.ts"])],
  });
  assert.deepEqual(startedNumbers(s), [5, 7]);
});

test("a begun issue that cannot start now holds back a conflicting new issue, and one worked on outside the set too", () => {
  const started = (begun: OpenIssue, more: Partial<TickState> = {}) =>
    startedNumbers(
      state({ runs: 3, issues: [files(5, ["src/x.ts"]), begun, files(9, ["src/y.ts"])], ...more }),
    );
  const blocked = { blockedBy: [99] };
  const silent = { silent: new Map([["gone", null]]) };
  const driven = { assignees: ["gone"], labels: ["driving"] };
  assert.deepEqual(started(files(8, ["src/x.ts"], { ...driven, ...blocked }), silent), [9]);
  assert.deepEqual(started(files(8, ["src/x.ts"], driven), silent), [8, 9]);
  assert.deepEqual(started(files(8, ["src/x.ts"], blocked)), [5, 9]);
  const outside = { inSet: false, hold: true };
  for (const working of [
    files(8, ["src/x.ts"], { ...outside, assignees: ["other"], labels: ["ask", "driving"] }),
    files(8, ["src/x.ts"], { ...outside, labels: ["ask", "doing"] }),
    files(8, ["src/x.ts"], { ...outside, labels: ["planned", "ask", "doing"] }),
  ]) {
    assert.deepEqual(started(working), [9]);
  }
  const idle = files(8, ["src/x.ts"], { ...outside, labels: ["ask"] });
  assert.deepEqual(started({ ...idle, labels: ["ask", "driving"] }), [5, 9]);
  assert.deepEqual(startedNumbers(state({ issues: [files(5, ["src/x.ts"]), idle] })), [5]);
});

test("the begun issues are shared before the new ones, ties by number, under one limit", () => {
  const gone = { assignees: ["gone"], labels: ["driving"] };
  const s = state({
    runs: 3,
    silent: new Map([["gone", null]]),
    issues: [files(5, ["a"]), files(6, ["b"]), files(7, ["c"], gone), files(8, ["d"], gone)],
  });
  assert.deepEqual(startedNumbers(s), [7, 8, 5]);
  assert.deepEqual(startedNumbers({ ...s, runs: 1 }), [7]);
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
    others: [{ login: "other", free: 2, weekly: null, missingSkills: [] }],
  });
  const both = plan(s);
  assert.deepEqual(
    both.starts.map((start) => start.issue),
    [7, 8],
  );
  assert.deepEqual(both.shared, []);
  const more = plan({ ...s, runs: 3 });
  assert.deepEqual(
    more.starts.map((start) => start.issue),
    [7, 8],
  );
  assert.deepEqual(
    more.shared.map((start) => start.issue),
    [6],
  );
  const one = plan({ ...s, runs: 1 });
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
      { login: "a", free: 2, weekly: null, missingSkills: [] },
      { login: "b", free: 1, weekly: null, missingSkills: [] },
    ],
    passed: new Map([
      [6, 1],
      [4, 2],
    ]),
  });
  const planned = plan(s);
  assert.deepEqual(planned.starts, []);
  assert.deepEqual(
    planned.shared.map((start) => start.issue),
    [5, 6, 7, 8],
  );
  assert.equal(planned.idle, false);
  assert.deepEqual(planned.passed, new Map([[6, 1]]));
  const alone = plan({ ...s, others: [] });
  assert.deepEqual(
    alone.shared.map((start) => start.issue),
    [5],
  );
  const busy = plan({
    ...s,
    terminals: [finishedDeps, term("t1", 4, "working")],
    ends: ends(end(4)),
    issues: [...s.issues, issue(4)],
  });
  assert.deepEqual(busy.shared, []);
});

const HUB = files(1, ["a", "b", "c"]);

const SPOKES = [files(2, ["a"]), files(3, ["b"]), files(4, ["c"])];

const DEAD: Partial<TickState> = { silent: new Map([["gone", null]]) };

const BY_DEAD = { assignees: ["gone"], labels: ["driving"] };

const LONG_AGO = T0 - LONG_WAIT_MS;

test("an issue that conflicts with three others lets the three start instead", () => {
  const s = state({ runs: 4, issues: [HUB, ...SPOKES] });
  assert.deepEqual(startedNumbers(s), [2, 3, 4]);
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

const waitingFor = (number: number, ...blockedBy: readonly number[]): OpenIssue =>
  issue(number, { blockedBy });

test("the issue that unlocks the most, directly and through other issues, goes first", () => {
  const chain = [waitingFor(20, 9), waitingFor(21, 20), waitingFor(22, 21)];
  const pair = [waitingFor(23, 5), waitingFor(24, 5)];
  const s = state({ runs: 1, issues: [issue(4), issue(5), issue(9), ...chain, ...pair] });
  assert.deepEqual(startedNumbers(s), [9]);
  assert.deepEqual(startedNumbers({ ...s, runs: 3 }), [9, 5, 4]);
  const hubUnlocks = state({ runs: 4, issues: [HUB, ...SPOKES, waitingFor(20, 1)] });
  assert.deepEqual(startedNumbers(hubUnlocks), [1]);
  const outOfReach = [
    issue(20, { blockedBy: [9, 5], inSet: false, hold: true, labels: ["ask"] }),
    issue(21, { blockedBy: [9], assignees: ["other"], labels: ["doing"] }),
  ];
  const held = state({ runs: 1, issues: [issue(5), issue(9), ...outOfReach] });
  assert.deepEqual(startedNumbers(held), [9]);
});

test("the unlock count orders own orphans and begun issues too, and never moves an issue between groups", () => {
  const mine = { assignees: [ME], labels: ["driving"] };
  const gone = { assignees: ["gone"], labels: ["driving"] };
  const s = state({
    runs: 6,
    silent: new Map([["gone", null]]),
    issues: [
      issue(1),
      issue(2),
      issue(3, gone),
      issue(4, gone),
      issue(5, mine),
      issue(6, mine),
      waitingFor(20, 6),
      waitingFor(21, 4),
      waitingFor(22, 2),
      waitingFor(23, 2),
    ],
  });
  assert.deepEqual(startedNumbers(s), [6, 5, 4, 3, 2, 1]);
});

test("equal unlock counts go by the fewest conflicts, then by number", () => {
  const waiting = [waitingFor(20, 1), waitingFor(21, 2), waitingFor(22, 3), waitingFor(23, 4)];
  const s = state({ runs: 4, issues: [HUB, ...SPOKES.toReversed(), ...waiting] });
  assert.deepEqual(startedNumbers(s), [2, 3, 4]);
  assert.deepEqual(startedNumbers({ ...s, runs: 1 }), [2]);
});

const since = (...waits: readonly (readonly [number, number])[]): Partial<TickState> => ({
  readySince: new Map(waits),
});

test("of several issues that waited 12 hours, only the one long wait goes first in a tick", () => {
  const issues = [
    files(1, []),
    files(2, []),
    files(3, []),
    files(4, []),
    files(5, [], BY_DEAD),
    files(6, [], BY_DEAD),
    files(7, [], BY_DEAD),
    waitingFor(20, 1),
    waitingFor(21, 1),
    waitingFor(22, 2),
    waitingFor(23, 5),
  ];
  const s = (...waits: readonly (readonly [number, number])[]) =>
    startedNumbers(state({ ...DEAD, runs: 7, issues, ...since(...waits) }));
  assert.deepEqual(s(), [5, 6, 7, 1, 2, 3, 4]);
  assert.deepEqual(s([4, LONG_AGO + 1], [7, LONG_AGO + 1]), [5, 6, 7, 1, 2, 3, 4]);
  assert.deepEqual(s([4, LONG_AGO], [7, LONG_AGO + 1]), [5, 6, 7, 4, 1, 2, 3]);
  assert.deepEqual(s([4, LONG_AGO - 2], [3, LONG_AGO - 1], [7, LONG_AGO]), [5, 6, 7, 4, 1, 2, 3]);
  assert.deepEqual(s([4, LONG_AGO], [3, LONG_AGO - 1], [7, LONG_AGO - 2]), [7, 5, 6, 1, 2, 3, 4]);
  assert.deepEqual(s([4, LONG_AGO], [3, LONG_AGO]), [5, 6, 7, 3, 1, 2, 4]);
  assert.deepEqual(s([4, LONG_AGO], [7, LONG_AGO]), [5, 6, 7, 4, 1, 2, 3]);
});

test("a high-numbered issue that waits while only lower-numbered ones start goes first after 12 hours", () => {
  const of = (sinceMs: number, issues: readonly OpenIssue[]) =>
    startedNumbers(state({ runs: 1, issues, ...since([90, sinceMs]) }));
  const apart = [files(1, ["a"]), files(2, ["b"]), files(90, ["c"])];
  const hub = [files(1, ["a"]), files(2, ["b"]), files(90, ["a", "b"])];
  for (const issues of [apart, hub]) {
    assert.deepEqual(of(LONG_AGO + 1, issues), [1]);
    assert.deepEqual(of(LONG_AGO, issues), [90]);
  }
});

const DRIVEN_HERE = { assignees: [ME], labels: ["driving"] };

const RUNNING_TWO: Partial<TickState> = {
  terminals: [finishedDeps, term("t1", 2, "working")],
  ends: ends(end(2)),
};

const behind = (holder: OpenIssue, more: Partial<TickState> = {}) =>
  startedNumbers(
    state({
      runs: 6,
      issues: [HUB, holder, files(3, ["b"]), files(4, ["c"]), files(5, ["z"])],
      ...since([1, LONG_AGO]),
      ...more,
    }),
  );

test("a long wait keeps its place behind a drive's run", () => {
  assert.deepEqual(behind(files(2, ["a"], DRIVEN_HERE), RUNNING_TWO), [5]);
  assert.deepEqual(behind(files(2, ["a"], { assignees: ["other"], labels: ["driving"] })), [5]);
  assert.deepEqual(behind(files(2, ["a"], { ...BY_DEAD, blockedBy: [99] }), DEAD), [5]);
  assert.deepEqual(behind(files(2, ["a"], DRIVEN_HERE)), [2, 5]);
  const next = state({
    runs: 6,
    ...RUNNING_TWO,
    issues: [
      files(1, ["a", "b"]),
      files(2, ["a"], DRIVEN_HERE),
      files(3, ["b"]),
      files(4, ["c"]),
      files(6, ["c", "d"]),
    ],
    ...since([1, LONG_AGO - 1], [6, LONG_AGO]),
  });
  assert.deepEqual(startedNumbers(next), [4]);
});

test("a long wait behind a person's work leaves the place to the next longest", () => {
  const waits = since([1, LONG_AGO - 1], [5, LONG_AGO]);
  const halfway = { assignees: [ME], labels: ["ask", "driving"], inSet: false, hold: true };
  for (const held of [{ assignees: [ME], labels: ["doing"] }, halfway]) {
    assert.deepEqual(behind(files(2, ["a"], held)), [3, 4, 5]);
    assert.deepEqual(behind(files(2, ["a"], held), waits), [5, 3, 4]);
  }
});

test("an issue that keeps being passed over starts", () => {
  const HOUR_MS = 60 * 60_000;
  const RUN_HOURS = 2;
  type Run = { readonly issue: OpenIssue; readonly startedAt: number };
  const hub = files(1, ["hub/"]);
  const hubStartsAt = (hours: number, remembers: boolean): number | null => {
    let runs: readonly Run[] = [];
    let waiting: readonly OpenIssue[] = [hub, files(2, ["hub/2"])];
    let readySince: ReadonlyMap<number, number> = new Map();
    for (let hour = 0; hour < hours; hour += 1) {
      const nowMs = T0 + hour * HOUR_MS;
      waiting = [...waiting, files(hour + 3, [`hub/${hour + 3}`])];
      runs = runs.filter((r) => hour - r.startedAt < RUN_HOURS);
      const planned = plan(
        state({
          runs: hour === 0 ? 1 : 2,
          nowMs,
          readySince,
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
      );
      const started = planned.shared.map((start) => start.issue);
      if (started.includes(hub.number)) {
        return hour;
      }
      runs = [
        ...runs,
        ...waiting
          .filter((i) => started.includes(i.number))
          .map((i) => ({ issue: i, startedAt: hour })),
      ];
      waiting = waiting.filter((i) => !started.includes(i.number));
      readySince = new Map(
        remembers ? waiting.map((i) => [i.number, readySince.get(i.number) ?? nowMs] as const) : [],
      );
    }
    return null;
  };
  const startedAt = hubStartsAt(100, true);
  assert.ok(
    startedAt !== null && startedAt * HOUR_MS <= LONG_WAIT_MS + RUN_HOURS * HOUR_MS,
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
  const planned = plan(s);
  assert.deepEqual(stillUnstarted(s, planned, new Set([2])), failedClaims(1, 6));
});

test("an issue whose lost run could not be closed is not picked, and holds its files", () => {
  const of = (unclosed: readonly number[]): readonly number[] =>
    plan(
      state({
        issues: [files(1, ["a"]), files(2, ["a"]), files(3, ["b"])],
        unclosed: new Set(unclosed),
      }),
    ).shared.map((start) => start.issue);
  assert.deepEqual(of([]), [3, 1]);
  assert.deepEqual(of([1]), [3]);
});

test("memoryOf reads what unstartedLine writes, and nothing from other text", () => {
  const of = (text: string): ReadonlyMap<number, string> =>
    memoryOf({ labels: { [UNSTARTED_LABEL]: text } }).unstarted;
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
    );
    return [planned.slots, planned.shared.map((start) => start.issue)];
  };
  assert.deepEqual(of({}), [1, [1]]);
  assert.deepEqual(of({ unstarted: failedClaims(1) }), [2, [1, 2]]);
  assert.deepEqual(of({ unstarted: failedClaims(1, 2) }), [3, [1, 2, 3]]);
  assert.deepEqual(of({ unstarted: failedClaims(4, 99) }), [1, [1]]);
  assert.deepEqual(of({ runs: 0, unstarted: failedClaims(1) }), [0, []]);
});

const waitOf = (
  number: number,
  more: Partial<TickState>,
  tried: readonly number[] = [],
  started: readonly number[] = [],
): Readiness | undefined => {
  const s = state(more);
  return readinessOf(s, plan(s).survey, new Set(tried), new Set(started)).get(number);
};

const contestedBy = (...logins: readonly string[]): TickState["contested"] =>
  new Map([[5, new Set(logins)]]);

const READINESS: readonly (readonly [string, Readiness, () => Readiness | undefined])[] = [
  ["a run started in this tick", "over", () => waitOf(5, { issues: [issue(5)] }, [5], [5])],
  [
    "a claim tried with no run, also on an issue that can start no more",
    "unknown",
    () => waitOf(5, { issues: [issue(5, { blockedBy: [9] })] }, [5]),
  ],
  [
    "a lost run's tab that could not be closed",
    "unknown",
    () => waitOf(5, { issues: [issue(5)], unclosed: new Set([5]) }),
  ],
  [
    "an issue another machine announced",
    "unknown",
    () => waitOf(5, { issues: [issue(5)], contested: contestedBy("gone") }),
  ],
  [
    "an open blocker",
    "over",
    () => waitOf(5, { issues: [issue(5, { blockedBy: [9], record: null })] }),
  ],
  [
    "a text deps has not judged, tried out or not",
    "unknown",
    () => {
      const stale = issue(5, { record: null });
      const found = [0, 2].map((times) =>
        waitOf(5, { issues: [stale], tries: tried(times, stale) }),
      );
      assert.equal(found[0], found[1]);
      return found[0];
    },
  ],
  ["a free issue", "ready", () => waitOf(5, { issues: [issue(5)] })],
  ["a silent machine's issue", "ready", () => waitOf(5, { ...DEAD, issues: [issue(5, BY_DEAD)] })],
];

for (const [name, expected, found] of READINESS) {
  test(`readinessOf: ${name} is ${expected}`, () => {
    assert.equal(found(), expected);
  });
}

test("readinessOf: any standing but free and silent is over", () => {
  const cases: readonly (readonly [string, Partial<OpenIssue>, Partial<TickState>])[] = [
    [
      "running",
      { assignees: [ME], labels: ["driving"] },
      { terminals: [finishedDeps, term("t1", 5, "working")], ends: ends(end(5)) },
    ],
    [
      "released",
      { assignees: [ME], labels: ["driving"] },
      { terminals: [finishedDeps, term("t1", 5, null, { live: false })], ends: ends(end(5)) },
    ],
    ["out", { inSet: false, hold: true, labels: ["ask"] }, {}],
    ["elsewhere", { assignees: ["rival"], labels: ["driving"] }, {}],
    ["person", { labels: ["doing"] }, {}],
    ["orphan", { assignees: [ME], labels: ["driving"] }, {}],
  ];
  for (const [standing, more, held] of cases) {
    const given = { issues: [issue(5, more)], ...held };
    assert.equal(standingsOf(state(given))[5], standing);
    assert.equal(waitOf(5, given), "over", standing);
  }
});

test("readinessOf: usage, a live deps lock, a full drive and a likely conflict leave an issue ready", () => {
  const running = {
    issues: [files(4, ["a"], { assignees: [ME], labels: ["driving"] }), files(5, ["a"])],
    terminals: [finishedDeps, term("t1", 4, "working")],
    ends: ends(end(4)),
  };
  assert.equal(waitOf(5, running), "ready");
  assert.equal(waitOf(5, { ...running, runs: 1 }), "ready");
  assert.equal(waitOf(5, { issues: [issue(5)], depsLocked: true }), "ready");
});

test("two drives that read the same state share the same issues in the same order", () => {
  const sharedBy = (login: string, other: string, held: readonly OpenIssue[]): readonly number[] =>
    plan(
      state({
        runs: 3,
        login,
        others: [{ login: other, free: 3, weekly: null, missingSkills: [] }],
        issues: [
          HUB,
          files(3, ["b"]),
          files(4, ["c"]),
          files(5, ["z"]),
          waitingFor(20, 5),
          ...held,
        ],
        readySince: new Map([[1, LONG_AGO]]),
      }),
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
    [[halfway], [5, 3, 4]],
    [[orphan, third], [5]],
  ] as const) {
    assert.deepEqual(sharedBy("ann", "bob", held), expected);
    assert.deepEqual(sharedBy("bob", "ann", held), expected);
  }
});

for (const [name, held] of [
  ["behind", { behind: true }],
  ["stopping", { stopping: true }],
] as const) {
  test(`a drive that is ${name} starts neither deps nor a run, and judges its terminals as before`, () => {
    const silentIssue = issue(8, { labels: ["driving"], assignees: ["gone"] });
    const orphan = issue(7, { labels: ["driving"], assignees: [ME] });
    const seen: readonly TickState[] = [
      state({ issues: [issue(5)] }),
      state({ issues: [orphan] }),
      state({ issues: [silentIssue], silent: new Map([["gone", null]]) }),
      state({ terminals: [], issues: [issue(5, { record: null })] }),
      state({
        terminals: [term("t5", 5, "working"), term("t6", 6, "done")],
        ends: ends(end(5), end(6, T0)),
        issues: [issue(5, { labels: ["driving"], assignees: [ME] }), issue(7)],
      }),
    ];
    for (const s of seen) {
      const before = plan(s);
      const none = plan({ ...s, ...held });
      assert.notDeepEqual([before.starts, before.shared], [[], []]);
      assert.deepEqual([none.starts, none.shared], [[], []]);
      assert.deepEqual(none.survey.judged, before.survey.judged);
      assert.deepEqual(none.survey.standings, before.survey.standings);
    }
  });
}

const holdingIn = (s: TickState, runElsewhere: readonly number[] = []) => {
  const survey = surveyOf(s);
  return holdingOf(s, survey, candidatesOf(s, survey), new Set(runElsewhere));
};

test("holdingOf names each issue in the way that no drive runs, whatever its labels, with the issues it holds back", () => {
  const out = { inSet: false, hold: true };
  const beside = (more: Partial<OpenIssue>): readonly OpenIssue[] => [
    files(9, ["a"]),
    files(1, ["a"], more),
    files(8, ["a"]),
    files(7, ["b"]),
  ];
  for (const [more, next, waitsOn] of [
    [{ ...out, labels: ["ask", "doing"] }, "answer-and-finish", []],
    [{ ...out, labels: ["ask", "doing"], assignees: ["bob"] }, "answer-and-finish", ["bob"]],
    [{ ...out, labels: ["ask", "driving"], assignees: ["ME"] }, "answer", []],
    [{ ...out, labels: ["ask", "driving"], assignees: ["bob"] }, "answer", ["bob"]],
    [{ labels: ["doing"], assignees: ["bob"] }, "finish", ["bob"]],
    [{ labels: ["doing"], assignees: [ME, "bob"] }, "finish", ["bob"]],
    [{ labels: ["doing"], assignees: [ME] }, "finish", []],
    [{ labels: ["doing"] }, "finish", []],
    [{ assignees: ["bob"] }, "finish", ["bob"]],
    [{ ...out, labels: ["decision", "driving"], assignees: ["bob"] }, "unlabel", ["bob"]],
    [{ ...out, labels: ["later", "driving"], assignees: [ME] }, "unlabel", []],
    [{ inSet: false, labels: ["driving"], assignees: [ME] }, "mark", []],
    [{ inSet: false, labels: ["driving"], assignees: ["bob"] }, "mark", ["bob"]],
    [{ inSet: false, labels: ["driving", "doing"], assignees: ["bob"] }, "finish", ["bob"]],
    [{ inSet: false, assignees: ["bob"] }, "finish", ["bob"]],
  ] as const) {
    const [held, ...others] = holdingIn(state({ issues: beside(more) }));
    assert.deepEqual(others, []);
    assert.deepEqual(held, {
      number: 1,
      title: "Issue 1",
      url: `${URL}/1`,
      labels: [],
      assignees: [],
      ...("labels" in more ? { labels: more.labels } : {}),
      ...("assignees" in more ? { assignees: more.assignees } : {}),
      waitsOn,
      next,
      blocks: [
        { number: 8, url: `${URL}/8` },
        { number: 9, url: `${URL}/9` },
      ],
    });
  }
  const running = { terminals: [finishedDeps, term("t1", 1, "working")], ends: ends(end(1)) };
  const announced = { contested: new Map([[1, new Set(["gone"])]]) };
  for (const [more, held, elsewhere] of [
    [{ ...out, labels: ["ask"] }, {}, []],
    [{ ...out, labels: ["decision"] }, {}, []],
    [{ labels: ["driving"], assignees: ["bob"] }, {}, []],
    [{ labels: ["driving"], assignees: [ME] }, running, []],
    [{ ...out, labels: ["ask", "driving"], assignees: [ME] }, running, []],
    [{ ...out, labels: ["decision", "driving"], assignees: [ME] }, running, []],
    [{ ...out, labels: ["ask", "driving"], assignees: ["bob"] }, {}, [1]],
    [{ ...out, labels: ["decision", "driving"], assignees: ["bob"] }, {}, [1]],
    [{}, announced, []],
  ] as const) {
    assert.deepEqual(
      holdingIn(state({ issues: beside(more), ...held }), elsewhere),
      [],
      JSON.stringify(more),
    );
  }
});

test("an unmarked issue keeps a likely conflict from starting while it is assigned, with driving or without, and never starts", () => {
  const beside = (more: Partial<OpenIssue>): TickState =>
    state({ issues: [files(1, ["a"], { inSet: false, ...more }), files(5, ["a"])] });
  for (const more of [
    { assignees: ["bob"] },
    { assignees: [ME] },
    { assignees: ["bob"], labels: ["driving"] },
    { assignees: [ME], labels: ["driving"] },
  ]) {
    assert.deepEqual(startedNumbers(beside(more)), [], JSON.stringify(more));
  }
  for (const more of [
    {},
    { labels: ["driving"] },
    { assignees: ["bob"], labels: ["decision"], hold: true },
  ]) {
    assert.deepEqual(startedNumbers(beside(more)), [5], JSON.stringify(more));
  }
});

test("holdingOf puts the issue that holds back the most first, then the lowest number", () => {
  const byHand = { labels: ["doing"] };
  const held = holdingIn(
    state({
      issues: [
        files(4, ["c"], byHand),
        files(3, ["a", "b"], byHand),
        files(2, ["a"], byHand),
        files(10, ["a"]),
        files(11, ["b", "c"]),
      ],
    }),
  );
  assert.deepEqual(
    held.map(({ number, blocks }) => [number, blocks.map((block) => block.number)]),
    [
      [3, [10, 11]],
      [2, [10]],
      [4, [11]],
    ],
  );
});

test("an issue held back by one holding alone starts once that holding is gone", () => {
  const free = files(5, ["a"]);
  for (const holder of [
    files(1, ["a"], { inSet: false, hold: true, labels: ["ask", "doing"] }),
    files(1, ["a"], {
      inSet: false,
      hold: true,
      labels: ["decision", "driving"],
      assignees: ["bob"],
    }),
  ]) {
    const held = state({ issues: [holder, free] });
    assert.deepEqual(startedNumbers(held), []);
    assert.deepEqual(
      holdingIn(held).map(({ number }) => number),
      [1],
    );
    const cleared = state({ issues: [free] });
    assert.deepEqual(startedNumbers(cleared), [5]);
    assert.deepEqual(holdingIn(cleared), []);
  }
});

test("holdingOf leaves out blocked, unjudged and settled-file issues, and sharedCandidatesOf an own orphan", () => {
  const holder = files(1, ["a", "lock"], { labels: ["doing"] });
  const orphan = files(5, ["a"], { labels: ["driving"], assignees: [ME] });
  const s = state({
    issues: [
      holder,
      files(2, ["a"], { blockedBy: [99] }),
      files(3, ["a"], { record: null, designed: [{ path: "a", kind: "wide" }] }),
      files(4, ["lock"]),
      orphan,
      files(6, ["a"]),
    ],
    settledFiles: ["lock"],
  });
  const survey = surveyOf(s);
  const heldBack = (candidates: readonly OpenIssue[]): readonly (readonly number[])[] =>
    holdingOf(s, survey, candidates, new Set()).map(({ blocks }) =>
      blocks.map(({ number }) => number),
    );
  assert.deepEqual(heldBack(candidatesOf(s, survey)), [[5, 6]]);
  assert.deepEqual(heldBack(sharedCandidatesOf(s, survey)), [[6]]);
});

const RUN_BY_ME = { labels: ["driving"], assignees: [ME] };

const RUN_BY_BOB = { labels: ["driving"], assignees: ["bob"] };

const runBy = (...numbers: readonly number[]): Partial<TickState> => ({
  terminals: [finishedDeps, ...numbers.map((n) => term(`t${n}`, n, "working"))],
  ends: ends(...numbers.map((n) => end(n))),
});

const runWaitsIn = (
  s: TickState,
  runs: readonly number[],
  started: readonly number[] = [],
): readonly (readonly [readonly number[], readonly number[]])[] => {
  const survey = withStarted(surveyOf(s), new Set(started));
  return runWaitsOf(s, survey, candidatesOf(s, survey), new Set(runs)).map((wait) => [
    wait.issues.map(({ number }) => number),
    wait.runs.map(({ number }) => number),
  ]);
};

test("runWaitsOf names the issues that wait only for a run of a drive, of this machine or another", () => {
  const own = state({ issues: [files(9, ["a"]), files(1, ["a"], RUN_BY_ME)], ...runBy(1) });
  assert.deepEqual(runWaitsIn(own, [1]), [[[9], [1]]]);
  const survey = surveyOf(own);
  assert.deepEqual(runWaitsOf(own, survey, candidatesOf(own, survey), new Set([1])), [
    { issues: [{ number: 9, url: `${URL}/9` }], runs: [{ number: 1, url: `${URL}/1` }] },
  ]);
  const elsewhere = state({ issues: [files(1, ["a"], RUN_BY_BOB), files(9, ["a"])] });
  assert.deepEqual(runWaitsIn(elsewhere, [1]), [[[9], [1]]]);
  const several = state({
    issues: [
      files(9, ["a"]),
      files(8, ["a", "b"]),
      files(7, ["a"]),
      files(2, ["b"], RUN_BY_BOB),
      files(1, ["a"], RUN_BY_ME),
    ],
    ...runBy(1),
  });
  assert.deepEqual(runWaitsIn(several, [1, 2]), [
    [[7, 9], [1]],
    [[8], [1, 2]],
  ]);
  const fresh = state({ issues: [files(1, ["a"]), files(9, ["a"])] });
  assert.deepEqual(startedNumbers(fresh), [1]);
  assert.deepEqual(runWaitsIn(fresh, []), []);
  assert.deepEqual(runWaitsIn(fresh, [1], [1]), [[[9], [1]]]);
});

test("runWaitsOf names no issue that is blocked, unjudged, held back by a person's issue too, or in nobody's way", () => {
  const beside = (
    waiting: OpenIssue,
    others: readonly OpenIssue[] = [],
    more: Partial<TickState> = {},
  ): TickState =>
    state({
      issues: [files(1, ["a", "lock"], RUN_BY_ME), waiting, ...others],
      ...runBy(1),
      ...more,
    });
  const waits = beside(files(9, ["a"]));
  assert.deepEqual(runWaitsIn(waits, [1]), [[[9], [1]]]);
  const person = files(2, ["a"], { labels: ["doing"] });
  const cases: readonly (readonly [string, TickState, readonly number[]])[] = [
    ["blocked", beside(files(9, ["a"], { blockedBy: [99] })), [1]],
    [
      "unjudged",
      beside(files(9, ["a"], { record: null, designed: [{ path: "a", kind: "wide" }] })),
      [1],
    ],
    ["a person's issue too", beside(files(9, ["a"]), [person]), [1]],
    ["in nobody's way", beside(files(9, ["b"])), [1]],
    ["a settled file", beside(files(9, ["lock"]), [], { settledFiles: ["lock"] }), [1]],
    [
      "a tab that could not be closed",
      state({
        issues: [files(1, ["a"], RUN_BY_ME), files(9, ["a"])],
        unclosed: new Set([1]),
      }),
      [],
    ],
  ];
  for (const [why, s, runs] of cases) {
    assert.deepEqual(runWaitsIn(s, runs), [], why);
  }
});

test("startWaitOf says nothing with no free slot or no wait, and names deps before any run", () => {
  const waits = [
    { issues: [{ number: 9, url: `${URL}/9` }], runs: [{ number: 1, url: `${URL}/1` }] },
  ];
  assert.equal(startWaitOf(false, true, waits), null);
  assert.equal(startWaitOf(false, false, waits), null);
  assert.equal(startWaitOf(true, false, []), null);
  assert.deepEqual(startWaitOf(true, true, waits), { on: "deps" });
  assert.deepEqual(startWaitOf(true, true, []), { on: "deps" });
  assert.deepEqual(startWaitOf(true, false, waits), { on: "runs", waits });
});

const entry = (label: string, skill: string, more: Partial<SkillEntry> = {}): SkillEntry => ({
  label,
  skill,
  args: "",
  for: `Issues about ${label}`,
  default: false,
  ...more,
});

const FIX = entry("bug", "acme:fix", { default: true });

const WRITE = entry("docs", "acme:docs");

const mapped = (installed: readonly string[], more: Partial<TickState>): TickState =>
  state({ skills: [FIX, WRITE], installedSkills: new Set(installed), ...more });

test("resolveSkill: one registered label picks its skill", () => {
  assert.deepEqual(resolveSkill(["planned", "docs"], [FIX, WRITE]), {
    kind: "skill",
    skill: "acme:docs",
    args: "",
    label: "docs",
  });
});

test("resolveSkill: two registered labels are ambiguous, in the order of the map", () => {
  assert.deepEqual(resolveSkill(["docs", "bug"], [FIX, WRITE]), {
    kind: "ambiguous",
    labels: ["bug", "docs"],
  });
});

test("resolveSkill: with one entry an issue without its label takes it", () => {
  assert.deepEqual(resolveSkill(["planned"], [FIX]), {
    kind: "skill",
    skill: "acme:fix",
    args: "",
    label: "bug",
  });
});

test("resolveSkill: with two entries an issue without a registered label is unlabelled", () => {
  assert.deepEqual(resolveSkill(["planned"], [FIX, WRITE]), { kind: "unlabelled" });
});

test("resolveSkill: labels match in any letter case", () => {
  assert.deepEqual(resolveSkill(["DOCS"], [FIX, WRITE]), {
    kind: "skill",
    skill: "acme:docs",
    args: "",
    label: "docs",
  });
});

test("two entries of one skill start each issue with the args of its own label", () => {
  const skills = [
    entry("bug", "acme:fix", { args: "fast", default: true }),
    entry("docs", "acme:fix", { args: "slow level=high" }),
  ];
  const issues = [issue(5, { labels: ["docs"] }), issue(6, { labels: ["bug"] })];
  assert.deepEqual(plannedRuns(mapped(["acme:fix"], { skills, issues })), [
    { kind: "run", issue: 5, url: `${URL}/5`, skill: "acme:fix", args: "slow level=high" },
    { kind: "run", issue: 6, url: `${URL}/6`, skill: "acme:fix", args: "fast" },
  ]);
});

const picksOf = (s: TickState) => {
  const survey = surveyOf(s);
  return {
    candidates: candidatesOf(s, survey).map(({ number }) => number),
    shared: sharedCandidatesOf(s, survey).map(({ number }) => number),
    ambiguous: survey.ambiguous.map((each) => each.issue),
    missing: survey.missingSkills.map((each) => each.issue),
    readiness: Object.fromEntries(readinessOf(s, survey, new Set(), new Set())),
  };
};

test("an issue whose skill is missing here is no candidate and stays ready", () => {
  const s = mapped(["acme:fix"], {
    issues: [issue(5, { labels: ["docs"] }), issue(6, { labels: ["bug"] })],
  });
  assert.deepEqual(picksOf(s), {
    candidates: [6],
    shared: [5, 6],
    ambiguous: [],
    missing: [5],
    readiness: { 5: "ready", 6: "ready" },
  });
  assert.deepEqual(surveyOf(s).missingSkills, [{ issue: 5, url: `${URL}/5`, skill: "acme:docs" }]);
  assert.deepEqual(plannedRuns(s), [
    { kind: "run", issue: 6, url: `${URL}/6`, skill: "acme:fix", args: "" },
  ]);
  const unread = { labels: ["docs"], record: null };
  const blocked = { labels: ["docs"], blockedBy: [99] };
  assert.deepEqual(picksOf({ ...s, issues: [issue(5, unread), issue(6, blocked)] }).missing, []);
  const lone = state({ issues: [issue(5)], installedSkills: new Set() });
  assert.deepEqual([startedNumbers(lone), picksOf(lone).missing], [[], [5]]);
});

test("an ambiguous issue is no candidate of any drive", () => {
  const labels = ["docs", "bug"];
  const held = [...labels, "driving"];
  const s = mapped(["acme:fix", "acme:docs"], {
    silent: new Map([["dead", null]]),
    issues: [
      issue(1, { labels }),
      issue(2, { labels: held, assignees: [ME] }),
      issue(3, { labels: held, assignees: ["dead"] }),
      issue(4, { labels, record: null }),
      issue(5, { labels, blockedBy: [99] }),
      issue(6, { labels: [...labels, "doing"] }),
      issue(7, { labels: held, assignees: ["cat"] }),
    ],
  });
  assert.deepEqual(picksOf(s), {
    candidates: [],
    shared: [],
    ambiguous: [1, 2, 3, 4],
    missing: [],
    readiness: { 1: "over", 2: "over", 3: "over", 4: "over", 5: "over", 6: "over", 7: "over" },
  });
  assert.deepEqual(surveyOf(s).ambiguous[0], {
    issue: 1,
    url: `${URL}/1`,
    labels: ["bug", "docs"],
  });
});

test("an ambiguous issue the drive hands back starts no deps and counts as no try", () => {
  const handedBack = issue(5, { labels: ["docs", "bug"], record: null });
  const s = mapped(["acme:fix", "acme:docs"], { terminals: [], issues: [handedBack] });
  assert.equal(surveyOf(s).deps, "pick");
  assert.deepEqual(depsStartCounted(s, surveyOf(s)), new Map());
  const unread = issue(6, { labels: ["bug"], record: null });
  const both = { ...s, issues: [handedBack, unread] };
  assert.equal(surveyOf(both).deps, "start");
  assert.deepEqual([...depsStartCounted(both, surveyOf(both)).keys()], [6]);
  const blocked = { ...s, issues: [{ ...handedBack, blockedBy: [99] }] };
  assert.equal(surveyOf(blocked).deps, "start");
});

test("an issue without a registered label waits for deps", () => {
  const bare = issue(5);
  const s = mapped(["acme:fix", "acme:docs"], {
    terminals: [],
    issues: [bare, issue(6, { labels: ["bug"] })],
  });
  assert.deepEqual(plan(s).starts, [{ kind: "deps", issue: null, url: null }]);
  assert.equal(picksOf(s).readiness[5], "unknown");
  const over = { ...s, tries: tried(2, bare) };
  assert.deepEqual(startedNumbers(over), [6]);
  assert.deepEqual(waitsOf(over, surveyOf(over)), [
    { why: "unjudged", issues: [`${URL}/5`], unlabelled: [`${URL}/5`] },
  ]);
  const startedTwice = { ...s, depsStarts: startedFor(2, bare) };
  assert.deepEqual(waitsOf(startedTwice, surveyOf(startedTwice)), [
    {
      why: "unread",
      issues: [`${URL}/5`],
      unlabelled: [`${URL}/5`],
      drive: "0.2.0",
      deps: "0.2.0",
    },
  ]);
  const alone = { ...s, skills: [FIX], issues: [bare] };
  assert.deepEqual(startedNumbers(alone), [5]);
});

test("an issue that cannot start here keeps no claim error", () => {
  const s = mapped(["acme:fix"], {
    issues: [
      issue(5, { labels: ["docs"] }),
      issue(6, { labels: ["docs", "bug"] }),
      issue(7, { labels: ["bug"] }),
    ],
    unstarted: new Map([5, 6, 7].map((n) => [n, "HTTP 502"])),
  });
  assert.deepEqual([...stillUnstarted(s, plan(s), new Set()).keys()], [7]);
});

test("judgedOf and takenByHandOf give what the survey holds, also while a stop is asked and a close failed", () => {
  const s = state({
    terminals: [term("t1", 1, "working"), term("t2", 2, "blocked"), term("td", null, "done")],
    issues: [
      issue(1, { labels: ["driving"], assignees: [ME] }),
      issue(2, { labels: ["driving"], assignees: [ME] }),
      issue(3, { labels: ["driving", "doing"] }),
      issue(4, { labels: ["doing"] }),
    ],
  });
  const judged = judgedOf(s);
  const takenByHand = takenByHandOf(s.issues);
  assert.deepEqual(
    judged.map(({ terminal }) => terminal.terminal),
    ["t1", "t2", "td"],
  );
  assert.deepEqual([...takenByHand], [3]);
  for (const more of [{}, { stopping: true }, { unclosed: new Set([1, 2]) }]) {
    const survey = surveyOf({ ...s, ...more });
    assert.deepEqual(survey.judged, judged);
    assert.deepEqual(survey.takenByHand, takenByHand);
  }
});

test("another program is one in the foreground that is not the terminal's own process", () => {
  assert.equal(otherProgramOf({ pid: 100, foreground: { name: "vim", pid: 200 } }), "vim");
  assert.equal(otherProgramOf({ pid: 100, foreground: { name: "zsh", pid: 100 } }), null);
  assert.equal(otherProgramOf({ pid: 100, foreground: null }), null);
  assert.equal(otherProgramOf({ pid: 100 }), null);
});

test("windowSilence reads the silent window's text out of either form, and nothing out of another error", () => {
  const json = (error: string): string => JSON.stringify({ error }, null, 2);
  assert.equal(windowSilence(json("the window did not answer")), "the window did not answer");
  assert.equal(windowSilence("herdr-app: the window hung up"), "the window hung up");
  assert.equal(
    windowSilence(
      "herdr-app: no Herdr window at /tmp/herdr-app.sock: No such file or directory (os error 2)",
    ),
    null,
  );
  assert.equal(windowSilence(json("unexpected call")), null);
  assert.equal(windowSilence(""), null);
});
