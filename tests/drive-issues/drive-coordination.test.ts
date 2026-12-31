import {
  markWaitsOf,
  type MarkWaits,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/marks.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  claimStep,
  claimWinner,
  unchangedSince,
  type Claim,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/claim.ts";
import {
  giveBackStep,
  wayOf,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/give-back.ts";
import {
  contestedIssuesOf,
  heartbeatAt,
  HEARTBEAT_STALE_MS,
  machinesOf,
  waitsForOf,
  othersOf,
  parseHeartbeats,
  renderDashboardBody,
  renderHeartbeat,
  runElsewhereOf,
  silentMachinesOf,
  snapshotOf,
  takeable,
  type Announcement,
  type HeartbeatInput,
  type MachineHeartbeat,
  type Stop,
  type Needs,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/dashboard.ts";
import {
  queueChanges,
  queueOf,
  queueRowsOf,
  QUEUE_POSTS_PER_TICK,
  readyComment,
  readySinceOf,
  renderQueueBody,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/queue.ts";
import {
  BODY_LIMIT,
  lowestKept,
  resolveDashboard,
  type DashboardComment,
} from "../../plugins/drive-issues/scripts/pure/dashboards.ts";
import type { PluginVersion } from "../../plugins/drive-issues/scripts/pure/version.ts";
import {
  stopKindOf,
  type DriveTerminal,
  type StopKind,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/herdr.ts";
import {
  holdingOf,
  surveyOf,
  runWaitsOf,
  sharedCandidatesOf,
  sharedSurveyOf,
  startWaitOf,
  type Holding,
  type IssueEnd,
  type OpenIssue,
  type StartWait,
  type TickState,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/pick.ts";
import {
  renderReturnComment,
  returnContextOf,
  returnSourcesOf,
  type ReturnContext,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/return-comment.ts";

const VERSION: PluginVersion = { version: "0.162.0", released: true };

const NO_MARKS = { unmarked: 0, keptOut: [] } as const;

const NOW = Date.parse("2026-12-17T12:00:00Z");

const URL = "https://github.com/o/r/issues";

const comment = (
  id: number,
  login: string,
  body: string,
  agoMs: number,
  updatedAgoMs = agoMs,
): DashboardComment => ({
  id,
  login,
  body,
  createdAtMs: NOW - agoMs,
  updatedAtMs: NOW - updatedAgoMs,
});

test("claimWinner returns the assignee whose latest assigned event came first, case-insensitively", () => {
  assert.equal(claimWinner([], []), null);
  assert.equal(claimWinner(["Solo"], []), "Solo");
  const events = [
    { id: 10, createdAtMs: 1, assignee: "alice" },
    { id: 20, createdAtMs: 2, assignee: "BOB" },
    { id: 30, createdAtMs: 3, assignee: "Alice" },
  ];
  assert.equal(claimWinner(["Alice", "bob"], events), "bob");
  assert.equal(claimWinner(["bob", "Alice"], events), "bob");
  assert.equal(claimWinner(["carol", "bob"], events), "bob");
  assert.equal(claimWinner(["dave", "Carol"], []), "Carol");
});

const claim = (more: Partial<Claim> = {}): Claim => ({
  open: true,
  labels: [],
  assignees: ["Me"],
  winner: "Me",
  ...more,
});

const ME_LOGIN = "me";

const claimCheck = (read: Claim): unknown =>
  claimStep({ step: "ClaimCheck", claim: read }, ME_LOGIN);

const recoverRead = (read: Claim): unknown =>
  claimStep({ step: "RecoverRead", claim: read }, ME_LOGIN);

const CLAIM_DROPPED = { actions: [], end: "dropped" };
const CLAIM_UNDONE = { actions: [{ do: "ClaimUndo" }], end: "dropped" };
const CLAIM_RECOVERED = { actions: [{ do: "RecoverUndo" }], end: "dropped" };

test("claimStep: a claim announces only a takeover, and goes on only while every silent login is still takeable", () => {
  for (const orphan of [true, false]) {
    const taking = { gone: ["dead", "gone"], orphan };
    assert.deepEqual(claimStep({ step: "Claim", ...taking }, ME_LOGIN), {
      actions: [{ do: "TakeoverAnnounce", from: ["dead", "gone"] }],
      next: { step: "TakeoverCheck", ...taking },
    });
    assert.deepEqual(claimStep({ step: "Claim", gone: [], orphan }, ME_LOGIN), {
      actions: [],
      next: { step: "ClaimRead", gone: [], orphan },
    });
    assert.deepEqual(
      claimStep({ step: "TakeoverCheck", ...taking, takeable: false }, ME_LOGIN),
      CLAIM_DROPPED,
    );
    assert.deepEqual(claimStep({ step: "TakeoverCheck", ...taking, takeable: true }, ME_LOGIN), {
      actions: [],
      next: { step: "ClaimRead", ...taking },
    });
  }
});

const claimRead = (
  more: Partial<Claim>,
  { orphan = false, gone = [] }: { readonly orphan?: boolean; readonly gone?: readonly string[] },
  login = ME_LOGIN,
): unknown => claimStep({ step: "ClaimRead", gone, orphan, claim: claim(more) }, login);

const FREE: Partial<Claim> = { assignees: [], winner: null };
const DEAD: Partial<Claim> = { assignees: ["dead"], winner: "dead", labels: ["driving"] };
const CLAIM_ADDED = { actions: [{ do: "ClaimAdd" }], next: { step: "ClaimCheck" } };
const CLAIM_TAKES_OVER = {
  actions: [{ do: "ClaimRemoveDead", logins: ["dead"] }, { do: "ClaimAdd" }],
  next: { step: "ClaimCheck" },
};

test("claimStep: the read before the claim goes on while only the login and the silent logins are assigned, in any letter case", () => {
  assert.deepEqual(claimRead(FREE, {}), CLAIM_ADDED);
  assert.deepEqual(claimRead({ ...FREE, labels: ["planned"] }, {}), CLAIM_ADDED);
  assert.deepEqual(claimRead({ assignees: ["ME"], winner: "ME" }, {}), CLAIM_ADDED);
  const takeover = { gone: ["dead"] };
  assert.deepEqual(claimRead(DEAD, takeover), CLAIM_TAKES_OVER);
  assert.deepEqual(claimRead({ ...DEAD, assignees: ["Dead"] }, takeover), CLAIM_TAKES_OVER);
  assert.deepEqual(claimRead({ ...DEAD, assignees: ["dead", "Me"] }, takeover), CLAIM_TAKES_OVER);
  assert.deepEqual(claimRead({ ...DEAD, ...FREE }, takeover), CLAIM_TAKES_OVER);
  const orphan = { orphan: true };
  assert.deepEqual(claimRead({ labels: ["driving"] }, orphan, "ME"), CLAIM_ADDED);
  assert.deepEqual(claimRead({ labels: ["planned", "driving"] }, orphan), CLAIM_ADDED);
  assert.deepEqual(
    claimRead({ ...DEAD, assignees: ["dead", "Me"] }, { orphan: true, gone: ["dead"] }),
    CLAIM_TAKES_OVER,
  );
});

test("claimStep: the read before the claim drops an issue that is no longer free, with nothing written", () => {
  const dropped: Readonly<
    Record<string, readonly [Parameters<typeof claimRead>[1], readonly Partial<Claim>[]]>
  > = {
    free: [
      {},
      [
        { assignees: ["rival"], winner: "rival" },
        { assignees: ["Me", "rival"] },
        { ...FREE, labels: ["ask"] },
        { ...FREE, open: false },
        { ...FREE, labels: ["doing"] },
      ],
    ],
    takeover: [
      { gone: ["dead"] },
      [
        { ...DEAD, assignees: ["rival"], winner: "rival" },
        { ...DEAD, assignees: ["dead", "rival"] },
        { ...DEAD, labels: ["driving", "ask"] },
        { ...DEAD, open: false },
        { ...DEAD, labels: ["driving", "doing"] },
      ],
    ],
    orphan: [
      { orphan: true },
      [
        { assignees: ["Me", "rival"], labels: ["driving"] },
        { assignees: ["rival"], winner: "rival", labels: ["driving"] },
        { ...FREE, labels: ["driving"] },
        { labels: ["driving"], open: false },
        { labels: [] },
        { labels: ["driving", "ask"] },
        { labels: ["driving", "doing"] },
        { labels: ["planned", "driving", "doing"] },
      ],
    ],
  };
  for (const [path, [target, reads]] of Object.entries(dropped)) {
    for (const read of reads) {
      assert.deepEqual(claimRead(read, target), CLAIM_DROPPED, `${path} ${JSON.stringify(read)}`);
    }
  }
});

test("claimStep: a claim whose reread does not show the login writes nothing", () => {
  assert.deepEqual(claimCheck(claim({ assignees: [], winner: null })), CLAIM_DROPPED);
  assert.deepEqual(claimCheck(claim({ assignees: ["rival"], winner: "rival" })), CLAIM_DROPPED);
});

test("claimStep: a claim another assignee won takes the login off, labelled doing or not", () => {
  for (const labels of [[], ["doing"], ["ask"]]) {
    const lost = claim({ assignees: ["rival", "Me"], winner: "rival", labels });
    assert.deepEqual(claimCheck(lost), CLAIM_UNDONE, labels.join());
  }
});

test("claimStep: a claim won on an issue a person took by hand writes nothing, with ask or driving too", () => {
  for (const labels of [["doing"], ["doing", "ask"], ["doing", "driving"], ["planned", "doing"]]) {
    assert.deepEqual(claimCheck(claim({ labels })), CLAIM_DROPPED, labels.join());
  }
});

test("claimStep: a claim won on an issue labelled ask takes the login off", () => {
  assert.deepEqual(claimCheck(claim({ labels: ["ask"] })), CLAIM_UNDONE);
});

test("claimStep: a claim won with neither labels the issue driving once and starts the run", () => {
  const labelled = { actions: [{ do: "ClaimDriving" }], end: "started" };
  assert.deepEqual(claimCheck(claim()), labelled);
  assert.deepEqual(claimCheck(claim({ labels: ["driving"] })), { actions: [], end: "started" });
  assert.deepEqual(claimCheck(claim({ labels: ["planned"] })), labelled);
});

test("claimStep: the recovery takes the login off a claim that is lost or incomplete, and leaves a complete one and a person's", () => {
  assert.deepEqual(recoverRead(claim()), CLAIM_RECOVERED);
  assert.deepEqual(recoverRead(claim({ labels: ["ask"] })), CLAIM_RECOVERED);
  assert.deepEqual(
    recoverRead(claim({ assignees: ["rival", "Me"], winner: "rival", labels: ["driving"] })),
    CLAIM_RECOVERED,
  );
  assert.deepEqual(recoverRead(claim({ labels: ["driving"] })), CLAIM_DROPPED);
  assert.deepEqual(recoverRead(claim({ labels: ["doing"] })), CLAIM_DROPPED);
  assert.deepEqual(recoverRead(claim({ assignees: [], winner: null })), CLAIM_DROPPED);
});

const LET_GO = [{ do: "LetGo" }, { do: "Removed" }];

test("giveBackStep: a release and a return announce themselves first, and a finish reads first", () => {
  for (const kind of ["Release", "Return"] as const) {
    assert.deepEqual(giveBackStep({ step: "GiveBack", kind }, ME_LOGIN), {
      actions: [{ do: "GiveBackAnnounce" }],
      next: { step: "GiveBackCheck", kind },
    });
  }
  assert.deepEqual(giveBackStep({ step: "GiveBack", kind: "Finish" }, ME_LOGIN), {
    actions: [],
    next: { step: "FinishRead" },
  });
});

test("giveBackStep: a finish goes on only with a return comment of this run", () => {
  assert.deepEqual(giveBackStep({ step: "FinishRead", commented: true }, ME_LOGIN), {
    actions: [{ do: "GiveBackAnnounce" }],
    next: { step: "GiveBackCheck", kind: "Finish" },
  });
  assert.deepEqual(giveBackStep({ step: "FinishRead", commented: false }, ME_LOGIN), {
    actions: LET_GO,
    end: "unreturned",
  });
});

test("giveBackStep: a give-back another login is taking over is let go, and else the claim is read", () => {
  for (const [kind, step] of [
    ["Release", "ReleaseClaim"],
    ["Return", "ReturnClaim"],
    ["Finish", "FinishClaim"],
  ] as const) {
    assert.deepEqual(giveBackStep({ step: "GiveBackCheck", kind, contested: true }, ME_LOGIN), {
      actions: LET_GO,
      end: "superseded",
    });
    assert.deepEqual(giveBackStep({ step: "GiveBackCheck", kind, contested: false }, ME_LOGIN), {
      actions: [],
      next: { step },
    });
  }
});

test("giveBackStep: a release edits only an issue it holds, removes the tab after the edit, and lets a person's go", () => {
  const released = (read: Claim): unknown =>
    giveBackStep({ step: "ReleaseClaim", claim: read }, ME_LOGIN);
  const edited = { actions: [{ do: "ReleaseEdit" }, { do: "Removed" }], end: "released" };
  assert.deepEqual(released(claim({ labels: ["driving"] })), edited);
  assert.deepEqual(released(claim({ labels: ["planned", "driving"] })), edited);
  for (const labels of [["doing"], ["planned", "doing"]]) {
    assert.deepEqual(released(claim({ labels })), { actions: LET_GO, end: "superseded" });
  }
  for (const more of [
    { open: false },
    { assignees: [], winner: null },
    { assignees: ["rival", "Me"], winner: "rival" },
  ]) {
    assert.deepEqual(released(claim(more)), { actions: LET_GO, end: "released" });
  }
});

test("giveBackStep: a return goes on only with an issue it holds, and takes its login off one it lost but not off a person's", () => {
  const returned = (more: Partial<Claim>): unknown =>
    giveBackStep({ step: "ReturnClaim", claim: claim(more) }, ME_LOGIN);
  const unassigned = {
    actions: [{ do: "ReturnUnassign" }, ...LET_GO],
    end: "superseded",
  };
  assert.deepEqual(returned({ labels: ["driving"] }), {
    actions: [{ do: "AskEnsured" }],
    next: { step: "ReturnComment" },
  });
  assert.deepEqual(returned({ assignees: ["rival", "Me"], winner: "rival" }), unassigned);
  assert.deepEqual(returned({ open: false }), unassigned);
  for (const more of [{ labels: ["doing"] }, { assignees: ["rival"], winner: "rival" }]) {
    assert.deepEqual(returned(more), { actions: LET_GO, end: "superseded" });
  }
});

test("giveBackStep: a return comments once, then adds ask, then releases, then removes the tab", () => {
  const rest = [{ do: "ReturnAsk" }, { do: "ReturnRelease" }, { do: "Removed" }];
  assert.deepEqual(giveBackStep({ step: "ReturnComment", commented: false }, ME_LOGIN), {
    actions: [{ do: "ReturnComment" }, ...rest],
    end: "returned",
  });
  assert.deepEqual(giveBackStep({ step: "ReturnComment", commented: true }, ME_LOGIN), {
    actions: rest,
    end: "returned",
  });
});

test("giveBackStep: a finish takes a left driving off an issue given back, and lets every other go", () => {
  const finished = (more: Partial<Claim>): unknown =>
    giveBackStep({ step: "FinishClaim", claim: claim(more) }, ME_LOGIN);
  const free = { assignees: [], winner: null };
  assert.deepEqual(finished({ ...free, labels: ["ask", "driving"] }), {
    actions: [{ do: "FinishEdit" }, { do: "Removed" }],
    end: "returned",
  });
  assert.deepEqual(finished({ ...free, labels: ["ask"] }), {
    actions: [{ do: "Removed" }],
    end: "returned",
  });
  for (const more of [{ labels: ["ask"] }, { ...free, labels: ["driving"] }]) {
    assert.deepEqual(finished(more), { actions: LET_GO, end: "superseded" });
  }
});

test("wayOf tells nothing of a closed tab whose release took only the login off, and tells every other lost run", () => {
  const terminal: DriveTerminal = {
    terminal: "t3",
    kind: "run",
    issue: 5,
    skill: null,
    live: false,
    status: null,
    stop: null,
    statusMs: 1,
    createdMs: 1,
    session: null,
  };
  const end: IssueEnd = {
    number: 5,
    url: "https://github.com/o/r/issues/5",
    open: true,
    closedAtMs: null,
    prs: [],
    assignees: [],
    labels: ["driving"],
    cutAtMs: null,
    stopComment: null,
  };
  const told = (
    more: Partial<IssueEnd>,
    shown: readonly string[] = [],
    run: DriveTerminal = terminal,
  ): unknown =>
    wayOf({ terminal: run, outcome: "superseded" }, { ...end, ...more }, new Set(shown));
  const closed = { to: "close", actions: LET_GO };
  assert.deepEqual(told({}), { ...closed, told: null });
  const lost = { ...closed, told: "superseded" };
  assert.deepEqual(told({ open: false }), lost);
  assert.deepEqual(told({ assignees: ["rival"] }), lost);
  assert.deepEqual(told({ labels: ["doing"] }), lost);
  assert.deepEqual(told({}, ["t3"]), lost);
  assert.deepEqual(told({}, [], { ...terminal, live: true }), lost);
});

test("wayOf tells a half-released run that cut its issue as cut, unless its tab was closed or someone holds the issue", () => {
  const terminal: DriveTerminal = {
    terminal: "t3",
    kind: "run",
    issue: 5,
    skill: null,
    live: true,
    status: "done",
    stop: null,
    statusMs: 1,
    createdMs: 1,
    session: null,
  };
  const end: IssueEnd = {
    number: 5,
    url: "https://github.com/o/r/issues/5",
    open: true,
    closedAtMs: null,
    prs: [],
    assignees: [],
    labels: ["driving"],
    cutAtMs: 1,
    stopComment: null,
  };
  const toldOf = (more: Partial<IssueEnd>, run: DriveTerminal, shown: readonly string[]) =>
    wayOf({ terminal: run, outcome: "superseded" }, { ...end, ...more }, new Set(shown));
  const exited = { ...terminal, live: false, status: null };
  const closed = { to: "close", actions: LET_GO };
  assert.deepEqual(toldOf({}, terminal, ["t3"]), { ...closed, told: "cut" });
  assert.deepEqual(toldOf({ labels: [] }, exited, ["t3"]), { ...closed, told: "cut" });
  assert.deepEqual(toldOf({}, exited, []), { ...closed, told: null });
  for (const held of [{ assignees: ["rival"] }, { labels: ["doing"] }]) {
    assert.deepEqual(toldOf(held, terminal, ["t3"]), { ...closed, told: "superseded" });
  }
});

test("wayOf finishes the return of a run whose last edit left driving, and tells nothing of a closed tab that returned nothing", () => {
  const terminal: DriveTerminal = {
    terminal: "t3",
    kind: "run",
    issue: 5,
    skill: null,
    live: false,
    status: null,
    stop: null,
    statusMs: 1,
    createdMs: 1,
    session: null,
  };
  const end: IssueEnd = {
    number: 5,
    url: "https://github.com/o/r/issues/5",
    open: true,
    closedAtMs: null,
    prs: [],
    assignees: [],
    labels: ["ask", "driving"],
    cutAtMs: null,
    stopComment: null,
  };
  const finish = { to: "give-back", kind: "Finish", run: terminal, outcome: "exited" };
  const lost = { terminal, outcome: "superseded" } as const;
  assert.deepEqual(wayOf(lost, end, new Set()), { ...finish, unreturned: null });
  assert.deepEqual(wayOf(lost, end, new Set(["t3"])), { ...finish, unreturned: "superseded" });
});

test("resolveDashboard keeps the lowest open, else reopens the lowest closed, else creates", () => {
  assert.deepEqual(resolveDashboard([12, 9, 15], [3]), { keep: 9, close: [12, 15] });
  assert.deepEqual(resolveDashboard([9], []), { keep: 9, close: [] });
  assert.deepEqual(resolveDashboard([], [8, 4]), { action: "reopen", number: 4 });
  assert.deepEqual(resolveDashboard([], []), { action: "create" });
});

test("lowestKept keeps the lowest and closes each other one once", () => {
  assert.deepEqual(lowestKept(100, []), { keep: 100, close: [] });
  assert.deepEqual(lowestKept(100, [99]), { keep: 99, close: [100] });
  assert.deepEqual(lowestKept(100, [102, 100, 101]), { keep: 100, close: [101, 102] });
});

const heartbeatInput = (more: Partial<HeartbeatInput> = {}): HeartbeatInput => ({
  login: "me",
  version: VERSION,
  needs: null,
  stop: null,
  runs: 2,
  free: 1,
  heldUntil: null,
  weekly: null,
  going: [{ kind: "run", issue: 12, url: `${URL}/12` }],
  passed: new Map(),
  missingSkills: [],
  updatedAtIso: "2026-12-17T12:00:00.000Z",
  ...more,
});

const beat = (commentId: number, login: string, stale: boolean): MachineHeartbeat => ({
  commentId,
  login,
  version: VERSION,
  needs: null,
  stop: null,
  updatedAtMs: 0,
  stale,
  free: 0,
  heldUntil: null,
  weekly: null,
  runs: new Set(),
  passed: new Map(),
  missingSkills: [],
  takingOver: null,
  givingBack: null,
});

test("renderHeartbeat writes the issues of the runs that go in ascending order, and parseHeartbeats reads the rest back", () => {
  const body = renderHeartbeat(
    heartbeatInput({
      going: [
        { kind: "run", issue: 12, url: `${URL}/12` },
        { kind: "deps", issue: null, url: null },
        { kind: "run", issue: 7, url: `${URL}/7` },
      ],
    }),
  );
  assert.equal(
    body,
    [
      "**[drive]** Machine: me",
      "Version: 0.162.0",
      "Runs: 3 going, 1 of 2 free",
      "Weekly: not read",
      "Issues: #7, #12",
      `- run #12 ${URL}/12`,
      "- deps",
      `- run #7 ${URL}/7`,
      "Updated: 2026-12-17T12:00:00.000Z",
    ].join("\n"),
  );
  const held = renderHeartbeat(
    heartbeatInput({
      going: [{ kind: "deps", issue: null, url: null }],
      heldUntil: "2026-12-17T13:00:00+09:00",
    }),
  );
  assert.match(held, /^Runs: 1 going, held until 2026-12-17T13:00:00\+09:00$/mu);
  assert.match(held, /^Issues: none$/mu);
  assert.match(held, /^- deps$/mu);
  const parsed = parseHeartbeats(
    [
      comment(7, "Me", body, 0, 60_000),
      comment(8, "dead", held, 0, HEARTBEAT_STALE_MS),
      comment(9, "x", "**[drive]** Machine: x\nRuns: 0 going", 0),
    ],
    NOW,
    HEARTBEAT_STALE_MS,
  );
  assert.deepEqual(parsed, [
    {
      ...beat(7, "Me", false),
      updatedAtMs: NOW - 60_000,
      free: 1,
      runs: new Set([7, 12]),
    },
    {
      ...beat(8, "dead", true),
      updatedAtMs: NOW - HEARTBEAT_STALE_MS,
      heldUntil: "2026-12-17T13:00:00+09:00",
    },
    { ...beat(9, "x", false), version: null, updatedAtMs: NOW },
  ]);
});

test("the weekly reading, the held time and the issues left round-trip through the heartbeat", () => {
  const weekly = {
    usedPercent: 50,
    resetsAtMs: Date.parse("2026-12-18T11:00:00.000Z"),
    keep: 10,
    readAtMs: Date.parse("2026-12-18T09:18:00.000Z"),
  };
  const passed = new Map([
    [15, Date.parse("2026-12-17T08:57:00.000Z")],
    [14, Date.parse("2026-12-17T08:55:00.000Z")],
  ]);
  const parsedOf = (body: string): MachineHeartbeat | undefined =>
    parseHeartbeats([comment(1, "alice", body, 0)], NOW, HEARTBEAT_STALE_MS)[0];
  const body = renderHeartbeat(heartbeatInput({ login: "alice", weekly, passed }));
  assert.equal(
    body,
    [
      "**[drive]** Machine: alice",
      "Version: 0.162.0",
      "Runs: 1 going, 1 of 2 free",
      "Weekly: spare 23.53%/h, used 50%, resets 2026-12-18T11:00:00.000Z, keep 10 (read 2026-12-18T09:18:00.000Z)",
      "Issues: #12",
      "Left to others: #14 (since 2026-12-17T08:55:00.000Z), #15 (since 2026-12-17T08:57:00.000Z)",
      `- run #12 ${URL}/12`,
      "Updated: 2026-12-17T12:00:00.000Z",
    ].join("\n"),
  );
  const free = parsedOf(body);
  assert.deepEqual([free?.free, free?.heldUntil, free?.weekly], [1, null, weekly]);
  assert.deepEqual(free?.passed, passed);
  const heldUntil = "2026-12-17T21:30:00+09:00";
  const held = parsedOf(renderHeartbeat(heartbeatInput({ heldUntil, weekly })));
  assert.deepEqual([held?.free, held?.heldUntil, held?.weekly], [0, heldUntil, weekly]);
  assert.deepEqual(held?.passed, new Map());
  const older = parsedOf(
    "**[drive]** Machine: alice\nRuns: 0 going, 2 of 2 free\nIssues: none\nUpdated: 2026-12-17T12:00:00.000Z",
  );
  assert.deepEqual([older?.free, older?.heldUntil, older?.weekly], [2, null, null]);
  assert.deepEqual(older?.passed, new Map());
  const oldLine = parsedOf(
    "**[drive]** Machine: alice\nRuns: 0 going, 2 of 2 free\nWeekly left: 40% (read 2026-12-17T11:58:00.000Z)\nIssues: none\nUpdated: 2026-12-17T12:00:00.000Z",
  );
  assert.deepEqual([oldLine?.free, oldLine?.weekly], [2, null]);
});

test("parseHeartbeats reads the plugin version, and null without a line or from a malformed one", () => {
  const versionIn = (body: string): PluginVersion | null | undefined =>
    parseHeartbeats([comment(1, "alice", body, 0)], NOW, HEARTBEAT_STALE_MS)[0]?.version;
  const body = renderHeartbeat(heartbeatInput());
  assert.deepEqual(versionIn(body), VERSION);
  assert.deepEqual(versionIn(heartbeatAt(body, "2026-12-17T12:02:00.000Z", null)), VERSION);
  const workingTree = { version: "0.162.0", released: false };
  assert.deepEqual(
    versionIn(renderHeartbeat(heartbeatInput({ version: workingTree }))),
    workingTree,
  );
  for (const line of ["", "Version: \n", "Version: v0.162.0\n", "Version: 0.162.0 or so\n"]) {
    const other = body.replace("Version: 0.162.0\n", line);
    assert.notEqual(other, body);
    assert.equal(versionIn(other), null, line);
  }
});

test("the line of what a drive needs is written and read back, on one capped line, and null when it is missing or malformed", () => {
  const needsIn = (body: string): Needs | null | undefined =>
    parseHeartbeats([comment(1, "alice", body, 0)], NOW, HEARTBEAT_STALE_MS)[0]?.needs;
  const needs: Needs = { version: "0.163.0", why: "auto updates of the plugin are off" };
  const body = renderHeartbeat(heartbeatInput({ needs, runs: 2, free: 0 }));
  const line = "Needs: 0.163.0: auto updates of the plugin are off\n";
  assert.ok(body.includes(`\nVersion: 0.162.0\n${line}Runs: 1 going, 0 of 2 free\n`), body);
  assert.deepEqual(needsIn(body), needs);
  assert.deepEqual(needsIn(heartbeatAt(body, "2026-12-17T12:02:00.000Z", null)), needs);
  assert.equal(needsIn(renderHeartbeat(heartbeatInput())), null);
  assert.doesNotMatch(renderHeartbeat(heartbeatInput()), /^Needs/mu);
  for (const other of ["", "Needs: \n", "Needs: v1: x\n", "Needs: 0.1: x\n", "Needs: 0.163.0\n"]) {
    assert.equal(needsIn(body.replace(line, other)), null, other);
  }
  const why = `a \`b\`\nVersion: 9.9.9\n${"x".repeat(300)}`;
  const long = renderHeartbeat(heartbeatInput({ needs: { ...needs, why } }));
  const lines = long.split("\n");
  assert.equal(lines.length, body.split("\n").length);
  const written = lines.find((each) => each.startsWith("Needs: ")) ?? "";
  assert.ok(written.startsWith("Needs: 0.163.0: a b Version: 9.9.9 xxx"), written);
  assert.equal(written.length, "Needs: 0.163.0: ".length + 200);
  assert.deepEqual(needsIn(long)?.why, written.slice("Needs: 0.163.0: ".length));
  const foreign = needsIn(body.replace(line, `Needs: 0.163.0: \`${"y".repeat(300)}\`\n`));
  assert.equal(foreign?.why, "y".repeat(200));
});

test("the line of a stop is written and read back in its three forms, and null when it is missing or malformed", () => {
  const stopIn = (body: string): Stop | null | undefined =>
    parseHeartbeats([comment(1, "alice", body, 0)], NOW, HEARTBEAT_STALE_MS)[0]?.stop;
  const forms: readonly (readonly [Stop, string])[] = [
    [{ kind: "stopping", waitsFor: ["#5", "deps"] }, "Stop: stopping, waits for #5, deps"],
    [{ kind: "stopping", waitsFor: [] }, "Stop: stopping, waits for nothing"],
    [{ kind: "stopped" }, "Stop: stopped"],
  ];
  for (const [stop, line] of forms) {
    const body = renderHeartbeat(heartbeatInput({ stop }));
    assert.ok(body.split("\n").includes(line), body);
    assert.deepEqual(stopIn(body), stop);
    assert.deepEqual(stopIn(heartbeatAt(body, "2026-12-17T12:02:00.000Z", null)), stop);
    for (const other of ["", "Stop: ", "Stop: later", "Stop: stopping, waits for 5", `${line}.`]) {
      assert.equal(stopIn(body.replace(line, other)), null, other);
    }
  }
  assert.doesNotMatch(renderHeartbeat(heartbeatInput()), /^Stop/mu);
  assert.equal(stopIn(renderHeartbeat(heartbeatInput())), null);
});

test("the other drives deal nothing to a drive that is stopping", () => {
  const othersAt = (more: Partial<HeartbeatInput>): readonly string[] =>
    othersOf(
      parseHeartbeats(
        [comment(1, "alice", renderHeartbeat(heartbeatInput({ login: "alice", ...more })), 0)],
        NOW,
        HEARTBEAT_STALE_MS,
      ),
      "me",
    ).map(({ login }) => login);
  assert.deepEqual(othersAt({ free: 1 }), ["alice"]);
  assert.deepEqual(othersAt({ free: 0, stop: { kind: "stopping", waitsFor: ["#5"] } }), []);
});

test("waitsForOf names the issues in ascending order, then deps", () => {
  const run = (issue: number) => ({ kind: "run", issue }) as const;
  const deps = { kind: "deps", issue: null } as const;
  assert.deepEqual(waitsForOf([run(12), deps, run(5)]), ["#5", "#12", "deps"]);
  assert.deepEqual(waitsForOf([]), []);
});

test("the Drives section shows a stop after the version, and a stopped machine is not also silent", () => {
  const waitsFor = ["#5"];
  const heartbeats: readonly MachineHeartbeat[] = [
    { ...beat(1, "busy", false), stop: { kind: "stopping", waitsFor } },
    { ...beat(2, "gone", true), stop: { kind: "stopping", waitsFor } },
    { ...beat(3, "over", true), stop: { kind: "stopped" } },
  ];
  const own = {
    commentId: 4,
    login: "me",
    version: VERSION,
    needs: null,
    stop: { kind: "stopping", waitsFor: [] },
    missingSkills: [],
  } as const;
  const body = renderDashboardBody(
    snapshotOf([], null, [], [], [], [], NO_MARKS, null, machinesOf(heartbeats, own)),
  );
  assert.equal(
    body.slice(body.indexOf("## Drives")),
    [
      "## Drives",
      "",
      "- `busy`: 0.162.0, stopping, waits for #5",
      "- `gone`: 0.162.0, stopping, waits for #5, silent",
      "- `over`: 0.162.0, stopped",
      "- `me`: 0.162.0, stopping, waits for nothing",
      "",
    ].join("\n"),
  );
});

test("two drives render the same Drives section from the same comments, with what each one needs", () => {
  const needs: Needs = { version: "0.163.0", why: "exit 1: `x`" };
  const comments = [
    comment(4, "me", renderHeartbeat(heartbeatInput({ login: "me", needs })), 0),
    comment(7, "bob", renderHeartbeat(heartbeatInput({ login: "bob" })), 0),
  ];
  const heartbeats = parseHeartbeats(comments, NOW, HEARTBEAT_STALE_MS);
  const sectionOf = (commentId: number, login: string, own: Needs | null): string => {
    const machines = machinesOf(heartbeats, {
      commentId,
      login,
      version: VERSION,
      needs: own,
      stop: null,
      missingSkills: [],
    });
    const body = renderDashboardBody(
      snapshotOf([], null, [], [], [], [], NO_MARKS, null, machines),
    );
    return body.slice(body.indexOf("## Drives"));
  };
  assert.equal(
    sectionOf(4, "me", needs),
    "## Drives\n\n- `me`: 0.162.0, needs 0.163.0 and starts nothing: `exit 1: x`\n- `bob`: 0.162.0\n",
  );
  assert.equal(sectionOf(7, "bob", null), sectionOf(4, "me", needs));
});

test("parseHeartbeats ignores a line it does not know", () => {
  const passed = new Map([[14, NOW]]);
  const body = renderHeartbeat(heartbeatInput({ login: "alice", passed }));
  const parsedOf = (body: string): MachineHeartbeat | undefined =>
    parseHeartbeats([comment(1, "alice", body, 0)], NOW, HEARTBEAT_STALE_MS)[0];
  const more = body.replace(
    "\nUpdated: ",
    "\nLater: #9 (since 2026-12-17T09:10:00.000Z)\nUpdated: ",
  );
  assert.notEqual(more, body);
  assert.deepEqual(parsedOf(more), parsedOf(body));
  assert.deepEqual(parsedOf(more)?.passed, passed);
});

const readyNote = (id: number, issue: number, createdAtMs: number): DashboardComment => ({
  id,
  login: "me",
  body: `**[drive]** Ready: #${issue}`,
  createdAtMs,
  updatedAtMs: createdAtMs + 1,
});

test("queueOf reads only a comment that is a Ready comment and nothing else", () => {
  const other = (id: number, body: string): DashboardComment => ({ ...readyNote(id, 5, 1), body });
  const comments = [
    readyNote(1, 5, 10),
    other(2, "**[drive]** Ready: #5 now"),
    other(3, "**[drive]** Ready: #0"),
    other(4, "> **[drive]** Ready: #5"),
    other(5, "**[drive]** Machine: me"),
    other(6, readyComment(7)),
  ];
  assert.deepEqual(queueOf(comments), [
    { commentId: 1, issue: 5, sinceMs: 10 },
    { commentId: 6, issue: 7, sinceMs: 1 },
  ]);
});

test("two Ready comments of one issue end up as the oldest one", () => {
  const entries = queueOf([
    readyNote(3, 5, 20),
    readyNote(9, 5, 10),
    readyNote(4, 5, 10),
    readyNote(5, 6, 30),
  ]);
  assert.deepEqual(
    readySinceOf(entries),
    new Map([
      [5, 10],
      [6, 30],
    ]),
  );
  for (const state of ["ready", "unknown"] as const) {
    const { posts, deletes } = queueChanges(
      entries,
      new Map([
        [5, state],
        [6, state],
      ]),
    );
    assert.deepEqual(posts, []);
    assert.deepEqual(
      deletes.map((entry) => entry.commentId),
      [3, 9],
    );
  }
});

test("a Ready comment stays while its issue's readiness is unknown", () => {
  const entries = queueOf([readyNote(1, 5, 1), readyNote(2, 6, 2), readyNote(3, 7, 3)]);
  const { posts, deletes } = queueChanges(
    entries,
    new Map([
      [5, "unknown"],
      [6, "over"],
      [8, "unknown"],
    ]),
  );
  assert.deepEqual(posts, []);
  assert.deepEqual(
    deletes.map((entry) => entry.issue),
    [6, 7],
  );
});

test("a tick posts at most 20 Ready comments, the lowest numbers first", () => {
  assert.equal(QUEUE_POSTS_PER_TICK, 20);
  const numbers = Array.from({ length: 25 }, (_, i) => 25 - i);
  const { posts, deletes } = queueChanges(
    queueOf([readyNote(1, 2, 1)]),
    new Map(numbers.map((n) => [n, "ready"] as const)),
  );
  assert.deepEqual(posts, [1, ...Array.from({ length: 19 }, (_, i) => i + 3)]);
  assert.deepEqual(deletes, []);
});

test("the queue body lists the longest wait first, equal ones by number, and None. without a wait", () => {
  const entries = queueOf([
    readyNote(1, 7, NOW),
    readyNote(2, 6, NOW),
    readyNote(3, 9, NOW - 1000),
    readyNote(4, 8, NOW - 2000),
    readyNote(5, 99, NOW - 3000),
  ]);
  const issues = [6, 7, 8, 9].map((n) => open(n));
  const rows = queueRowsOf(
    entries,
    new Map([
      [6, "ready"],
      [7, "ready"],
      [8, "over"],
      [9, "unknown"],
    ]),
    issues,
  );
  assert.deepEqual(
    renderQueueBody(rows)
      .split("\n")
      .filter((line) => line.startsWith("- ")),
    [
      "- #9 Issue 9 (since 2026-12-17T11:59:59.000Z)",
      "- #6 Issue 6 (since 2026-12-17T12:00:00.000Z)",
      "- #7 Issue 7 (since 2026-12-17T12:00:00.000Z)",
    ],
  );
  assert.match(renderQueueBody([]), /\n\nNone\.\n$/u);
});

test("othersOf leaves out the own, silent, full and held machines", () => {
  const weekly = { usedPercent: 50, resetsAtMs: 2, keep: 10, readAtMs: 1 };
  assert.deepEqual(
    othersOf(
      [
        { ...beat(1, "ME", false), free: 2, weekly },
        { ...beat(2, "silent", true), free: 2, weekly },
        { ...beat(3, "full", false), free: 0, weekly },
        { ...beat(4, "held", false), heldUntil: "2026-12-17T21:30:00+09:00", weekly },
        { ...beat(5, "Open", false), free: 2, weekly },
        { ...beat(6, "unread", false), free: 1 },
      ],
      "me",
    ),
    [
      { login: "Open", free: 2, weekly, missingSkills: [] },
      { login: "unread", free: 1, weekly: null, missingSkills: [] },
    ],
  );
});

test("silentMachinesOf maps the silent machines of other logins to the issue each one gives back", () => {
  const silent = silentMachinesOf(
    [
      beat(1, "Dead", true),
      { ...beat(2, "gone", true), givingBack: 5 },
      { ...beat(3, "alive", false), givingBack: 7 },
      beat(4, "ME", true),
    ],
    "me",
  );
  assert.deepEqual(
    silent,
    new Map([
      ["dead", null],
      ["gone", 5],
    ]),
  );
  const cases: readonly (readonly [string, number, boolean])[] = [
    ["DEAD", 5, true],
    ["gone", 5, false],
    ["Gone", 6, true],
    ["alive", 5, false],
    ["me", 5, false],
  ];
  for (const [login, issue, expected] of cases) {
    assert.equal(takeable(silent, issue, login), expected, `${login} #${issue}`);
  }
});

const MACHINE_COMMENT = renderHeartbeat(
  heartbeatInput({
    weekly: { usedPercent: 50, resetsAtMs: NOW + 3_600_000, keep: 10, readAtMs: NOW },
    passed: new Map([[14, NOW]]),
  }),
).split("\n");

const LATER = "2026-12-17T12:02:00.000Z";

const announcedIn = (
  body: string,
): Pick<MachineHeartbeat, "takingOver" | "givingBack"> | undefined => {
  const [heartbeat] = parseHeartbeats([comment(1, "me", body, 0)], NOW, HEARTBEAT_STALE_MS);
  return heartbeat && { takingOver: heartbeat.takingOver, givingBack: heartbeat.givingBack };
};

test("heartbeatAt writes, replaces and drops either announcement, rewrites the time and keeps every other line", () => {
  const rest = MACHINE_COMMENT.slice(0, -1);
  const issuesAt = rest.indexOf("Issues: #12");
  const withLine = (line: string): string =>
    [...rest.slice(0, issuesAt + 1), line, ...rest.slice(issuesAt + 1), `Updated: ${LATER}`].join(
      "\n",
    );
  const plain = [...rest, `Updated: ${LATER}`].join("\n");
  const body = MACHINE_COMMENT.join("\n");
  const announcements: readonly (readonly [Announcement, string])[] = [
    [{ kind: "taking-over", issue: 7, from: ["Dead", "gone"] }, "Taking over: #7 from Dead, gone"],
    [{ kind: "taking-over", issue: 8, from: ["dead"] }, "Taking over: #8 from dead"],
    [{ kind: "giving-back", issue: 7 }, "Giving back: #7"],
    [{ kind: "giving-back", issue: 12 }, "Giving back: #12"],
  ];
  assert.equal(heartbeatAt(body, LATER, null), plain);
  for (const [first, firstLine] of announcements) {
    const added = heartbeatAt(body, LATER, first);
    assert.equal(added, withLine(firstLine));
    assert.equal(heartbeatAt(added, LATER, null), plain);
    for (const [next, nextLine] of announcements) {
      assert.equal(heartbeatAt(added, LATER, next), withLine(nextLine));
    }
  }
});

test("parseHeartbeats reads the issue a machine takes over or gives back, and neither without a line", () => {
  const body = MACHINE_COMMENT.join("\n");
  const none = { takingOver: null, givingBack: null };
  assert.deepEqual(announcedIn(body), none);
  const takeover = { issue: 7, from: ["Dead", "gone"] };
  assert.deepEqual(announcedIn(heartbeatAt(body, LATER, { kind: "taking-over", ...takeover })), {
    takingOver: takeover,
    givingBack: null,
  });
  assert.deepEqual(announcedIn(heartbeatAt(body, LATER, { kind: "giving-back", issue: 7 })), {
    takingOver: null,
    givingBack: 7,
  });
  for (const line of ["Giving back: #0", "Giving back: #7 and more", "- Giving back: #7"]) {
    assert.deepEqual(announcedIn(`${body}\n${line}`), none);
  }
});

test("contestedIssuesOf maps the takeovers of the other logins to whom they take from, silent ones included", () => {
  const heartbeats = [
    { ...beat(1, "ME", false), takingOver: { issue: 4, from: ["x"] } },
    { ...beat(2, "alive", false), takingOver: { issue: 5, from: ["ME"] } },
    { ...beat(3, "silent", true), takingOver: { issue: 6, from: ["b"] } },
    { ...beat(5, "Third", true), takingOver: { issue: 5, from: ["c"] } },
    beat(4, "idle", false),
  ];
  assert.deepEqual(
    contestedIssuesOf(heartbeats, "me"),
    new Map([
      [5, new Set(["me", "c"])],
      [6, new Set(["b"])],
    ]),
  );
});

const open = (number: number, more: Partial<OpenIssue> = {}): OpenIssue => ({
  number,
  title: `Issue ${number}`,
  url: `${URL}/${number}`,
  labels: [],
  assignees: [],
  inSet: true,
  hold: false,
  blockedBy: [],
  fingerprint: "",
  record: null,
  designed: null,
  cut: false,
  ...more,
});

test("renderDashboardBody holds no time and no @ mention", () => {
  const snapshot = snapshotOf(
    [
      open(6, { assignees: ["bob", "alice"] }),
      open(5, { assignees: ["carol"] }),
      open(9, { labels: ["ask"], title: "Pick a name" }),
      open(10, { labels: ["ask"] }),
    ],
    null,
    [],
    [],
    [{ why: "hold", url: `${URL}/10`, blocks: [`${URL}/11`] }],
    [{ number: 40, title: "Done", url: "https://github.com/o/r/pull/40" }],
    NO_MARKS,
    { count: 3, number: 61 },
    [beat(1, "bob", false)],
  );
  assert.deepEqual(
    snapshot.working.map((w) => w.number),
    [5, 6],
  );
  assert.deepEqual(snapshot.waits, [
    { label: "hold", url: `${URL}/10`, detail: `holds back ${URL}/11` },
    { label: "ask", url: `${URL}/9`, detail: "Pick a name" },
  ]);
  const body = renderDashboardBody(snapshot);
  assert.doesNotMatch(body, /@/u);
  assert.doesNotMatch(body, /[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{2}:[0-9]{2}/u);
  assert.match(body, /^- #6 Issue 6 \(`bob`, `alice`\)$/mu);
  assert.match(body, /^## Working$/mu);
  assert.match(body, /^## Waiting on you$/mu);
  assert.match(body, /^## Merged in the last 24 hours$/mu);
  assert.match(body, /^- #40 Done https:\/\/github\.com\/o\/r\/pull\/40$/mu);
  assert.match(body, /^Ready, not started: 3 \(#61\)\n\n## Working$/mu);
  assert.match(body, /^## Drives\n\n- `bob`: 0\.162\.0$/mu);
  const empty = renderDashboardBody({
    working: [],
    startWait: null,
    skillWaits: [],
    holding: [],
    waits: [],
    merged: [],
    marks: NO_MARKS,
    queue: null,
    machines: [],
  });
  assert.doesNotMatch(empty, /Ready, not started/u);
  assert.equal(empty.match(/^None\.$/gmu)?.length, 6);
  assert.equal(renderDashboardBody(snapshot), body);
});

test("the Drives section has one line per heartbeat by comment id, the own one from what this tick writes", () => {
  const heartbeats = [
    { ...beat(9, "tree", false), version: { version: "0.163.0", released: false } },
    { ...beat(4, "me", true), version: { version: "0.161.0", released: true } },
    { ...beat(7, "old", false), version: null },
    beat(2, "gone", true),
    { ...beat(3, "lost", true), version: null },
  ];
  const versionsOf = (seen: readonly MachineHeartbeat[]): string => {
    const own = {
      commentId: 4,
      login: "me",
      version: VERSION,
      needs: null,
      stop: null,
      missingSkills: [],
    };
    const body = renderDashboardBody(
      snapshotOf([], null, [], [], [], [], NO_MARKS, null, machinesOf(seen, own)),
    );
    return body.slice(body.indexOf("## Drives"));
  };
  assert.equal(
    versionsOf(heartbeats),
    [
      "## Drives",
      "",
      "- `gone`: 0.162.0, silent",
      "- `lost`: unknown, silent",
      "- `me`: 0.162.0",
      "- `old`: unknown",
      "- `tree`: 0.163.0 (working tree)",
      "",
    ].join("\n"),
  );
  assert.equal(versionsOf(heartbeats.toReversed()), versionsOf(heartbeats));
  assert.equal(versionsOf([]), "## Drives\n\n- `me`: 0.162.0\n");
});

const LONG_TITLE = "x".repeat(200);

const holder = (number: number, more: Partial<Holding> = {}): Holding => ({
  number,
  title: `Issue ${number}`,
  url: `${URL}/${number}`,
  labels: [],
  assignees: [],
  waitsOn: [],
  next: "finish",
  blocks: [{ number: 9, url: `${URL}/9` }],
  ...more,
});

test("the dashboard lists what holds back others, the most first, with how many and which", () => {
  const holding = [
    holder(7, {
      labels: ["ask", "doing"],
      assignees: ["bob"],
      blocks: [8, 9, 10].map((number) => ({ number, url: `${URL}/${number}` })),
    }),
    holder(3),
  ];
  const body = renderDashboardBody(snapshotOf([], null, [], holding, [], [], NO_MARKS, null, []));
  assert.ok(
    body.includes(
      [
        "## Holding back others",
        "",
        "- #7 Issue 7 (labels: `ask`, `doing`; assigned to: `bob`) holds back 3: #8, #9, #10",
        "- #3 Issue 3 (labels: none; assigned to: nobody) holds back 1: #9",
        "",
        "## Waiting on you",
      ].join("\n"),
    ),
    body,
  );
});

const touching = (number: number, more: Partial<OpenIssue> = {}): OpenIssue =>
  open(number, { record: { fingerprint: "", files: [{ path: "a", kind: "wide" }] }, ...more });

const runOn = (issue: number): DriveTerminal => ({
  terminal: `t${issue}`,
  kind: "run",
  issue,
  skill: null,
  live: true,
  status: "working",
  stop: null,
  statusMs: 1,
  createdMs: 1,
  session: null,
});

const endOf = ({ number, url, assignees, labels }: OpenIssue): IssueEnd => ({
  number,
  url,
  open: true,
  closedAtMs: null,
  prs: [],
  assignees,
  labels,
  cutAtMs: null,
  stopComment: null,
});

const readBy = (
  login: string,
  issues: readonly OpenIssue[],
  terminals: readonly DriveTerminal[],
): TickState => ({
  runs: 2,
  terminals,
  ends: new Map(issues.map((issue) => [issue.number, endOf(issue)])),
  shown: new Set(),
  issues,
  tries: new Map(),
  depsStarts: new Map(),
  version: VERSION,
  depsVersion: null,
  behind: false,
  stopping: false,
  login,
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
  nowMs: NOW,
});

test("two drives render one dashboard body for the same issues, with an own orphan and a run labelled ask", () => {
  const issues = [
    touching(1, { labels: ["doing"], assignees: ["cat"] }),
    touching(2, { labels: ["driving"], assignees: ["ann"] }),
    touching(3, { labels: ["ask", "driving"], assignees: ["ann"], inSet: false, hold: true }),
    touching(4),
  ];
  const heartbeats = parseHeartbeats(
    [
      comment(
        1,
        "ann",
        renderHeartbeat(
          heartbeatInput({
            login: "ann",
            going: [{ kind: "run", issue: 3, url: `${URL}/3` }],
          }),
        ),
        0,
      ),
      comment(2, "bob", renderHeartbeat(heartbeatInput({ login: "bob", going: [] })), 0),
    ],
    NOW,
    HEARTBEAT_STALE_MS,
  );
  const seenBy = (login: string, terminals: readonly DriveTerminal[]) => {
    const state = readBy(login, issues, terminals);
    const survey = surveyOf(state);
    const holding = holdingOf(
      state,
      survey,
      sharedCandidatesOf(state, survey),
      runElsewhereOf(heartbeats, login),
    );
    return {
      standings: [2, 3].map((n) => survey.standings.get(n)),
      body: renderDashboardBody(
        snapshotOf(issues, null, [], holding, [], [], NO_MARKS, null, heartbeats),
      ),
    };
  };
  const ann = seenBy("ann", [runOn(3)]);
  const bob = seenBy("bob", []);
  assert.deepEqual(ann.standings, ["orphan", "running"]);
  assert.deepEqual(bob.standings, ["elsewhere", "out"]);
  assert.equal(ann.body, bob.body);
  assert.match(
    ann.body,
    /^## Holding back others\n\n- #1 Issue 1 \(labels: `doing`; assigned to: `cat`\) holds back 1: #4\n\n## /mu,
  );
});

const waitingSection = (body: string): string =>
  body.slice(body.indexOf("## Waiting to start"), body.indexOf("## Holding back others"));

test("the dashboard says what waits to start, apart from what holds back others", () => {
  const links = (...numbers: readonly number[]) =>
    numbers.map((number) => ({ number, url: `${URL}/${number}` }));
  const bodyWith = (startWait: StartWait | null): string =>
    renderDashboardBody(snapshotOf([], startWait, [], [holder(3)], [], [], NO_MARKS, null, []));
  for (const [startWait, lines] of [
    [null, ["None."]],
    [{ on: "deps" }, ["- deps is running. The drives pick issues once it has ended."]],
    [
      {
        on: "runs",
        waits: [
          { issues: links(12, 15), runs: links(10) },
          { issues: links(13), runs: links(10, 11) },
        ],
      },
      [
        "- #12 and #15 wait for #10, which is running: likely conflict.",
        "- #13 waits for #10 and #11, which are running: likely conflict.",
      ],
    ],
  ] as const) {
    const body = bodyWith(startWait);
    assert.ok(
      body.includes(
        [
          "## Working",
          "",
          "None.",
          "",
          "## Waiting to start",
          "",
          ...lines,
          "",
          "## Holding back others",
          "",
          "- #3 Issue 3 (labels: none; assigned to: nobody) holds back 1: #9",
          "",
        ].join("\n"),
      ),
      body,
    );
  }
});

test("two drives render one dashboard body while an issue waits for a run of one of them", () => {
  const issues = [touching(3, { labels: ["driving"], assignees: ["ann"] }), touching(4)];
  const heartbeats = parseHeartbeats(
    [
      comment(
        1,
        "ann",
        renderHeartbeat(
          heartbeatInput({
            login: "ann",
            going: [{ kind: "run", issue: 3, url: `${URL}/3` }],
          }),
        ),
        0,
      ),
      comment(2, "bob", renderHeartbeat(heartbeatInput({ login: "bob", going: [] })), 0),
    ],
    NOW,
    HEARTBEAT_STALE_MS,
  );
  const bodyOf = (login: string, own: readonly number[]): string => {
    const state = readBy(login, issues, own.map(runOn));
    const survey = surveyOf(state);
    const candidates = sharedCandidatesOf(state, survey);
    const elsewhere = runElsewhereOf(heartbeats, login);
    const shared = sharedSurveyOf(state);
    const waits = runWaitsOf(
      state,
      shared,
      sharedCandidatesOf(state, shared),
      new Set([...own, ...elsewhere]),
    );
    return renderDashboardBody(
      snapshotOf(
        issues,
        startWaitOf(true, false, waits),
        [],
        holdingOf(state, survey, candidates, elsewhere),
        [],
        [],
        NO_MARKS,
        null,
        heartbeats,
      ),
    );
  };
  const ann = bodyOf("ann", [3]);
  assert.equal(ann, bodyOf("bob", []));
  assert.equal(
    waitingSection(ann),
    "## Waiting to start\n\n- #4 waits for #3, which is running: likely conflict.\n\n",
  );
});

test("sharedSurveyOf gives every drive one standing per issue, whatever only its own drive knows of it", () => {
  const byAnn = { labels: ["driving"], assignees: ["ann"] };
  const issues = [
    touching(1, byAnn),
    touching(2, { ...byAnn, cut: true, blockedBy: [9] }),
    touching(3, byAnn),
    touching(4),
    touching(5, { assignees: ["ann"] }),
    touching(6, { ...byAnn, inSet: false, hold: true, labels: ["ask", "driving"] }),
    touching(7),
  ];
  const ann: TickState = {
    ...readBy("ann", issues, [runOn(1), { ...runOn(3), live: false, status: null }]),
    unclosed: new Set([4]),
  };
  const bob = readBy("bob", issues, []);
  const own = surveyOf(ann).standings;
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((n) => own.get(n)),
    ["running", "orphan", "released", "running", "person"],
  );
  const { standings } = sharedSurveyOf(ann);
  assert.deepEqual(standings, sharedSurveyOf(bob).standings);
  assert.deepEqual(standings, surveyOf(bob).standings);
});

test("parseHeartbeats reads the issues a machine runs, and runElsewhereOf leaves out silent machines and the own one", () => {
  const goingOf = (...issues: readonly number[]): HeartbeatInput["going"] => [
    { kind: "deps", issue: null, url: null },
    ...issues.map((n) => ({ kind: "run", issue: n, url: `${URL}/${n}` }) as const),
  ];
  const said = (login: string, ...issues: readonly number[]): string =>
    renderHeartbeat(
      heartbeatInput({ login, going: goingOf(...issues), passed: new Map([[99, NOW]]) }),
    );
  const heartbeats = parseHeartbeats(
    [
      comment(1, "Me", said("Me", 1), 0),
      comment(2, "ann", said("ann", 12, 7), 0),
      comment(3, "bob", said("bob", 20), 0),
      comment(4, "gone", said("gone", 30), 0, HEARTBEAT_STALE_MS),
      comment(5, "none", said("none"), 0),
      comment(6, "bare", "**[drive]** Machine: bare", 0),
    ],
    NOW,
    HEARTBEAT_STALE_MS,
  );
  assert.deepEqual(
    heartbeats.map(({ runs }) => [...runs]),
    [[1], [7, 12], [20], [30], [], []],
  );
  assert.deepEqual(runElsewhereOf(heartbeats, "me"), new Set([7, 12, 20]));
});

test("the queue body and the dashboard body stay within BODY_LIMIT and say how many lines they left out", () => {
  const numbers = Array.from({ length: 1000 }, (_, i) => i + 1);
  const row = (n: number) => ({ number: n, title: LONG_TITLE, sinceMs: NOW + n });
  const listed = (body: string): readonly string[] =>
    body.split("\n").filter((line) => line.startsWith("- "));
  const queue = renderQueueBody(numbers.map(row));
  assert.ok(queue.length <= BODY_LIMIT && queue.length > BODY_LIMIT - 500, `${queue.length}`);
  const rows = listed(queue);
  assert.match(rows[0] ?? "", /^- #1 /u);
  assert.equal(rows.at(-1), `- and ${1000 - (rows.length - 1)} more`);
  const line = { number: 1, title: LONG_TITLE, url: URL, assignees: ["bob"] };
  const dashboard = renderDashboardBody({
    working: numbers.map(() => line),
    startWait: {
      on: "runs",
      waits: numbers.map((number) => ({
        issues: [{ number, url: URL }],
        runs: Array.from({ length: 20 }, (_, i) => ({ number: 2000 + i, url: URL })),
      })),
    },
    skillWaits: [],
    holding: numbers.map((number) => holder(number, { title: LONG_TITLE })),
    waits: numbers.map(() => ({ label: "ask", url: URL, detail: LONG_TITLE })),
    merged: numbers.map(() => line),
    marks: NO_MARKS,
    queue: { count: 1000, number: 61 },
    machines: numbers.map((n) => ({ ...beat(n, "m".repeat(39), true), version: null })),
  });
  assert.ok(dashboard.length <= BODY_LIMIT, `${dashboard.length}`);
  assert.equal(dashboard.match(/^- and [0-9]+ more$/gmu)?.length, 6);
});

test("stopKindOf names the three kinds of a blocked session", () => {
  for (const kind of ["question", "permission", "auth"]) {
    assert.equal(stopKindOf({ state: "blocked", kind, msg: "approve Bash: ls /Users/x" }), kind);
  }
});

test("stopKindOf names an error by how its message starts", () => {
  const cases: readonly (readonly [string, StopKind])[] = [
    ["You've hit your session limit · resets 3pm", "usage-limit"],
    ["You've hit your weekly limit · resets Monday", "usage-limit"],
    ["API Error: Your computer went to sleep mid-response.", "asleep"],
    ["API Error: 529 Overloaded", "api"],
    ["Request timed out", "api"],
    ["There's an issue with the selected model (claude-x).", "model"],
  ];
  for (const [msg, kind] of cases) {
    assert.equal(stopKindOf({ state: "error", msg }), kind, msg);
  }
});

test("stopKindOf is null for an unknown text, an unknown kind and every other state", () => {
  assert.equal(stopKindOf({ state: "error", msg: "Something else: API Error" }), null);
  assert.equal(stopKindOf({ state: "error" }), null);
  assert.equal(stopKindOf({ state: "blocked", kind: "other" }), null);
  assert.equal(stopKindOf({ state: "blocked", kind: null }), null);
  assert.equal(stopKindOf({ state: "blocked" }), null);
  assert.equal(stopKindOf({ state: "done", kind: "question", msg: "API Error" }), null);
  assert.equal(stopKindOf({ state: null }), null);
  assert.equal(stopKindOf(null), null);
  assert.equal(stopKindOf(undefined), null);
});

const CLOSING =
  "Answer here or update the issue body, then remove the `ask` label, and a drive picks the issue up again.";

const BARE: ReturnContext = {
  outcome: "asks",
  stop: null,
  session: null,
  prs: [],
  stopCommentUrl: null,
};

const OUTCOMES: readonly (readonly [ReturnContext["outcome"], string])[] = [
  ["asks", "It waits on an answer only you can give."],
  ["error", "It hit an error."],
  ["ended", "It ended without merging."],
  ["exited", "Claude Code exited while the issue was still open."],
];

const STOPS: readonly (readonly [StopKind, string])[] = [
  ["question", "It asked a question."],
  ["permission", "It waits on a permission for a command or a tool."],
  ["auth", "It waits on a login to Claude Code."],
  ["usage-limit", "It hit an error: the usage limit was reached."],
  ["asleep", "It hit an error: the computer went to sleep in the middle of an answer."],
  ["api", "It hit an error: the Claude API failed or did not answer."],
  ["model", "It hit an error: the model is not available."],
];

const STOP_URL = "https://github.com/o/r/issues/5#issuecomment-9";

test("renderReturnComment is the stop, the pull requests, the details, the session and the closing line, in that order", () => {
  const cases = [
    ...OUTCOMES.map(([outcome, sentence]) => ({ outcome, stop: null, sentence })),
    ...OUTCOMES.flatMap(([outcome]) =>
      STOPS.map(([stop, sentence]) => ({ outcome, stop, sentence })),
    ),
  ];
  const prs = [
    { url: "https://github.com/o/r/pull/9", draft: true, state: "OPEN" },
    { url: "https://github.com/o/r/pull/7", draft: false, state: "OPEN" },
  ];
  const listed =
    "Pull requests:\n- https://github.com/o/r/pull/9 (draft)\n- https://github.com/o/r/pull/7";
  const unposted = " The run posted no question on the issue: ask the session what it needs.";
  for (const { outcome, stop, sentence } of cases) {
    for (const stopCommentUrl of [null, STOP_URL]) {
      const extra = stop === "question" && stopCommentUrl === null ? unposted : "";
      const first = ["**[drive]** Returned: the run stopped.", sentence];
      const details = stopCommentUrl === null ? [] : [`Details: ${STOP_URL}`];
      assert.equal(
        renderReturnComment({ ...BARE, outcome, stop, stopCommentUrl }),
        [
          ...first,
          ...details,
          `The run's session is on the machine that ran it.${extra}`,
          CLOSING,
        ].join("\n\n"),
      );
      assert.equal(
        renderReturnComment({ outcome, stop, session: "1-2", prs, stopCommentUrl }),
        [
          ...first,
          listed,
          ...details,
          `To open the run's session, run \`claude --resume 1-2\` in this repository's clone on the machine that ran it.${extra}`,
          CLOSING,
        ].join("\n\n"),
      );
    }
  }
});

test("returnContextOf keeps the open pull requests, and the stopped comment that is not older than the run", () => {
  const open = { url: "https://github.com/o/r/pull/9", draft: true, state: "OPEN" };
  const closed = { url: "https://github.com/o/r/pull/8", draft: false, state: "CLOSED" };
  const run = { stop: "question", session: "1-2", createdMs: 1_000 } as const;
  const contextAt = (createdAtMs: number | null): ReturnContext =>
    returnContextOf(
      "exited",
      run,
      returnSourcesOf(
        {
          prs: [open, closed],
          stopComment: createdAtMs === null ? null : { url: STOP_URL, createdAtMs },
        },
        run,
      ),
    );
  const wanted = { outcome: "exited", stop: "question", session: "1-2", prs: [open] };
  for (const [createdAtMs, stopCommentUrl] of [
    [null, null],
    [999, null],
    [1_000, STOP_URL],
    [1_001, STOP_URL],
  ] as const) {
    assert.deepEqual(contextAt(createdAtMs), { ...wanted, stopCommentUrl });
  }
  assert.deepEqual(returnSourcesOf(undefined, run), { prs: [], stopCommentUrl: null });
});

test("Missing skills goes through the heartbeat and back", () => {
  const read = (missingSkills: readonly string[]): readonly string[] | undefined => {
    const body = heartbeatAt(
      renderHeartbeat(heartbeatInput({ missingSkills })),
      "2026-12-17T12:05:00.000Z",
      { kind: "giving-back", issue: 5 },
    );
    assert.equal(/^Missing skills: /mu.test(body), missingSkills.length > 0);
    return parseHeartbeats([comment(1, "me", body, 0)], NOW, HEARTBEAT_STALE_MS)[0]?.missingSkills;
  };
  for (const missing of [[], ["acme:docs"], ["acme:docs", "fix"]]) {
    assert.deepEqual(read(missing), missing);
  }
  assert.deepEqual(
    othersOf([{ ...beat(2, "bob", false), free: 1, missingSkills: ["fix"] }], "me").map(
      ({ missingSkills }) => missingSkills,
    ),
    [["fix"]],
  );
});

test("unchangedSince takes an open issue with the same assignees, and with driving once it has any", () => {
  const claim = { open: true, labels: ["driving"], assignees: ["Me"], winner: "Me" };
  assert.equal(unchangedSince(claim, ["me"]), true);
  assert.equal(unchangedSince({ ...claim, labels: [], assignees: [] }, []), true);
  assert.equal(unchangedSince(claim, []), false);
  assert.equal(unchangedSince(claim, ["bob"]), false);
  assert.equal(unchangedSince({ ...claim, assignees: ["me", "bob"] }, ["me"]), false);
  assert.equal(unchangedSince({ ...claim, open: false }, ["me"]), false);
  for (const labels of [[], ["driving", "ask"], ["driving", "doing"]]) {
    assert.equal(unchangedSince({ ...claim, labels }, ["me"]), false, labels.join(" "));
  }
});

test("the dashboard says first under Waiting to start what waits for a mark, also with nothing else there", () => {
  const linesOf = (marks: MarkWaits, startWait: StartWait | null = null): readonly string[] =>
    waitingSection(renderDashboardBody(snapshotOf([], startWait, [], [], [], [], marks, null, [])))
      .split("\n")
      .slice(2, -2);
  const url = `${URL}/5`;
  assert.deepEqual(
    linesOf(
      {
        unmarked: 12,
        keptOut: [
          { number: 5, url, author: "mallory" },
          { number: 6, url, author: null },
        ],
      },
      { on: "deps" },
    ),
    [
      "- 12 open issues carry no `auto`, so no drive starts them.",
      "- #5 carries `auto`, but its author `mallory` has no write access, so no drive starts it. A member who wants it done files an issue of their own.",
      "- #6 carries `auto`, but its author's account is gone, so no drive starts it. A member who wants it done files an issue of their own.",
      "- deps is running. The drives pick issues once it has ended.",
    ],
  );
  assert.deepEqual(linesOf({ unmarked: 1, keptOut: [] }), [
    "- 1 open issue carries no `auto`, so no drive starts it.",
  ]);
  assert.deepEqual(linesOf(NO_MARKS), ["None."]);
});

test("markWaitsOf counts the unmarked issues nothing else holds, and names the marked ones their author keeps out", () => {
  const at = (number: number, more: Partial<Parameters<typeof markWaitsOf>[0][number]> = {}) => ({
    number,
    url: `${URL}/${number}`,
    labels: [],
    author: "ann",
    marked: false,
    inSet: false,
    hold: false,
    dashboard: false,
    ...more,
  });
  const outsider = { marked: true, author: "mallory" };
  assert.deepEqual(
    markWaitsOf([
      at(1),
      at(2, { labels: ["doing"] }),
      at(3, { hold: true }),
      at(4, { dashboard: true }),
      at(9, outsider),
      at(5, { marked: true, author: null }),
      at(6, { marked: true, inSet: true }),
      at(7, { ...outsider, hold: true }),
      at(8, { ...outsider, dashboard: true }),
    ]),
    {
      unmarked: 1,
      keptOut: [
        { number: 5, url: `${URL}/5`, author: null },
        { number: 9, url: `${URL}/9`, author: "mallory" },
      ],
    },
  );
});
