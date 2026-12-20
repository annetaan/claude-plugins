import { DEPS_TRIES, triesAt, type StaleIssue } from "../../../../scripts/pure/deps-dashboard.ts";
import {
  blockersOf,
  conflictingFiles,
  holdsOf,
  type Edge,
} from "../../../../scripts/pure/deps-graph.ts";
import type { FileTouch } from "../../../../scripts/pure/deps-record.ts";
import type { Next } from "../../../../scripts/pure/project-view.ts";
import { assignedTo, byHand } from "./claim.ts";
import type { Member, RunStart } from "./deal.ts";
import { DEPS_START, type DriveTerminal, type Start } from "./herdr.ts";
import type { ReturnOutcome } from "./return-comment.ts";
import { standingOf, takenFrom, type Holds, type Standing } from "./standing.ts";

export type PrRef = { readonly url: string; readonly draft: boolean; readonly state: string };

export type IssueEnd = {
  readonly number: number;
  readonly url: string;
  readonly open: boolean;
  readonly closedAtMs: number | null;
  readonly prs: readonly PrRef[];
  readonly assignees: readonly string[];
  readonly labels: readonly string[];
};

export type Outcome =
  | "finished"
  | "released"
  | "superseded"
  | "going"
  | "asks"
  | "error"
  | "ended"
  | "exited";

export type Shown = ReadonlySet<string>;

export type OpenIssue = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
  readonly project: boolean;
  readonly started: boolean;
  readonly inProject: boolean;
  readonly inSet: boolean;
  readonly hold: boolean;
  readonly blockedBy: readonly number[];
  readonly fingerprint: string;
  readonly record: { readonly fingerprint: string; readonly files: readonly FileTouch[] } | null;
};

export type TickState = {
  readonly runs: number;
  readonly terminals: readonly DriveTerminal[];
  readonly ends: ReadonlyMap<number, IssueEnd>;
  readonly shown: Shown;
  readonly issues: readonly OpenIssue[];
  readonly tries: ReadonlyMap<number, StaleIssue>;
  readonly login: string;
  readonly silent: ReadonlyMap<string, number | null>;
  readonly depsLocked: boolean;
  readonly others: readonly Member[];
  readonly passed: ReadonlyMap<number, number>;
  readonly contested: ReadonlyMap<number, ReadonlySet<string>>;
  readonly settledFiles: readonly string[];
  readonly overtaken: ReadonlyMap<number, number>;
  readonly unstarted: ReadonlyMap<number, string>;
  readonly unclosed: ReadonlySet<number>;
  readonly nowMs: number;
};

export type NextRead = Next | { readonly failure: string };

export type Judged = { readonly terminal: DriveTerminal; readonly outcome: Outcome };

export type DepsPhase = "start" | "going" | "pick";

export type Round = {
  readonly judged: readonly Judged[];
  readonly free: number;
  readonly deps: DepsPhase;
  readonly standings: ReadonlyMap<number, Standing>;
  readonly takenByHand: ReadonlySet<number>;
  readonly stale: readonly OpenIssue[];
};

export type Plan = {
  readonly round: Round;
  readonly slots: number;
  readonly starts: readonly Start[];
  readonly shared: readonly RunStart[];
  readonly unpicked: readonly number[];
  readonly passed: ReadonlyMap<number, number>;
  readonly overtaken: ReadonlyMap<number, number>;
  readonly idle: boolean;
};

export type Wait =
  | { readonly why: "unjudged"; readonly issues: readonly string[] }
  | { readonly why: "hold"; readonly url: string; readonly blocks: readonly string[] }
  | {
      readonly why: "project";
      readonly url: string;
      readonly next: "user" | "stop";
      readonly reason: string;
      readonly issues: readonly string[];
    }
  | { readonly why: "taken"; readonly url: string; readonly prs: readonly PrRef[] }
  | { readonly why: "cleanup"; readonly target: number | string; readonly url: string | null };

export type CleanupTarget = {
  readonly kind: string;
  readonly name: string;
  readonly state: string;
  readonly pr: { readonly number: number; readonly url: string } | null;
};

const byNumber = (a: { readonly number: number }, b: { readonly number: number }): number =>
  a.number - b.number;

export const isStale = (issue: OpenIssue): boolean =>
  issue.inSet && issue.record?.fingerprint !== issue.fingerprint;

export const outcomeOf = (
  t: DriveTerminal,
  end: IssueEnd | undefined,
  shown: Shown,
  login: string,
  contested: ReadonlyMap<number, ReadonlySet<string>>,
): Outcome => {
  if (
    t.kind !== "deps" &&
    end !== undefined &&
    (byHand(t.kind === "pj-auto", end.labels) ||
      !assignedTo(end.assignees, login) ||
      (t.live && takenFrom(contested, end.number, login)))
  ) {
    const movedAway = end.assignees.length > 0 && !assignedTo(end.assignees, login);
    return !movedAway &&
      !end.open &&
      t.live &&
      t.status === "done" &&
      t.statusMs !== null &&
      end.closedAtMs !== null &&
      t.statusMs > end.closedAtMs
      ? "finished"
      : "superseded";
  }
  return runOutcomeOf(t, end, shown);
};

const runOutcomeOf = (t: DriveTerminal, end: IssueEnd | undefined, shown: Shown): Outcome => {
  const over = t.kind === "deps" || (end !== undefined && !end.open);
  if (t.live) {
    switch (t.status) {
      case "blocked":
        return "asks";
      case "error":
        return "error";
      case "done": {
        const after =
          t.kind === "deps" ||
          (t.statusMs !== null &&
            end?.closedAtMs !== null &&
            end?.closedAtMs !== undefined &&
            t.statusMs > end.closedAtMs);
        return over && after ? "finished" : "ended";
      }
      case "idle":
        return t.kind === "deps" ? "finished" : "going";
      default:
        return "going";
    }
  }
  if (over) {
    return "finished";
  }
  return shown.has(t.terminal) ? "exited" : "released";
};

export const stopOf = (
  t: DriveTerminal,
  end: IssueEnd | undefined,
  shown: Shown,
): ReturnOutcome | null => {
  const outcome = runOutcomeOf(t, end, shown);
  return outcome === "asks" || outcome === "error" || outcome === "ended" || outcome === "exited"
    ? outcome
    : null;
};

export const holdsIssue = (outcome: Outcome): boolean =>
  outcome !== "finished" && outcome !== "released" && outcome !== "superseded";

const triedOut = (tries: TickState["tries"], issue: OpenIssue): boolean =>
  triesAt(tries, issue) >= DEPS_TRIES;

const depsPhase = (
  judged: readonly Judged[],
  stale: readonly OpenIssue[],
  state: TickState,
): DepsPhase => {
  if (state.depsLocked || judged.some((j) => j.terminal.kind === "deps" && j.outcome === "going")) {
    return "going";
  }
  const closesDeps = judged.some((j) => j.terminal.kind === "deps");
  return !closesDeps && stale.some((issue) => !triedOut(state.tries, issue)) ? "start" : "pick";
};

const numbersOf = (issues: readonly { readonly number: number }[]): ReadonlySet<number> =>
  new Set(issues.map((issue) => issue.number));

const STARTABLE: readonly Standing[] = ["free", "orphan", "silent"];

export const roundOf = (state: TickState): Round => {
  const judged: readonly Judged[] = state.terminals.map((terminal) => ({
    terminal,
    outcome: outcomeOf(
      terminal,
      terminal.issue === null ? undefined : state.ends.get(terminal.issue),
      state.shown,
      state.login,
      state.contested,
    ),
  }));
  const issuesWhere = (holding: (outcome: Outcome) => boolean): ReadonlySet<number> =>
    new Set(
      judged.flatMap((j) =>
        j.terminal.issue !== null && holding(j.outcome) ? [j.terminal.issue] : [],
      ),
    );
  const holds: Holds = {
    login: state.login,
    running: issuesWhere(holdsIssue),
    released: issuesWhere((outcome) => outcome === "released"),
    silent: state.silent,
    contested: state.contested,
  };
  const standings = new Map(
    state.issues.map((issue) => {
      const standing = standingOf(issue, holds);
      const heldByTab = state.unclosed.has(issue.number) && STARTABLE.includes(standing);
      return [issue.number, heldByTab ? "running" : standing] as const;
    }),
  );
  const goingRuns = judged.filter(
    (j) => j.terminal.kind !== "deps" && j.outcome === "going",
  ).length;
  const stale = state.issues.filter(
    (issue) => isStale(issue) && standings.get(issue.number) !== "running",
  );
  return {
    judged,
    free: Math.max(0, state.runs - goingRuns),
    deps: depsPhase(judged, stale, state),
    standings,
    takenByHand: numbersOf(
      state.issues.filter(
        (issue) => byHand(issue.project, issue.labels) && issue.labels.includes("driving"),
      ),
    ),
    stale,
  };
};

const standingAs = (
  state: TickState,
  round: Round,
  kinds: readonly Standing[],
): readonly OpenIssue[] =>
  state.issues.filter((issue) => {
    const standing = round.standings.get(issue.number);
    return standing !== undefined && kinds.includes(standing);
  });

const unblocked = (state: TickState, round: Round): readonly OpenIssue[] =>
  standingAs(state, round, STARTABLE).filter((issue) => issue.blockedBy.length === 0);

export const candidatesOf = (state: TickState, round: Round): readonly OpenIssue[] =>
  unblocked(state, round)
    .filter((issue) => !isStale(issue))
    .toSorted(byNumber);

const projectNumbers = (state: TickState, round: Round): readonly number[] =>
  candidatesOf(state, round)
    .filter((issue) => issue.project)
    .map((issue) => issue.number);

export const parentsToRead = (state: TickState): readonly number[] => {
  const round = roundOf(state);
  return round.free > 0 && round.deps === "pick" ? projectNumbers(state, round) : [];
};

export const dashboardParentsToRead = (state: TickState): readonly number[] =>
  projectNumbers(state, roundOf(state));

const PROJECT_STEPS: readonly string[] = ["split", "doctor", "issue", "project-pr"];

const USER_STEPS: readonly string[] = ["merge-project-pr", "cleanup"];

export const startsProject = (next: NextRead | undefined): boolean =>
  next !== undefined &&
  "next" in next &&
  (PROJECT_STEPS.includes(next.next) || (next.next === "user" && USER_STEPS.includes(next.why)));

const filesOf = (issue: OpenIssue): readonly FileTouch[] => issue.record?.files ?? [];

const startOf = (issue: OpenIssue, nexts: ReadonlyMap<number, NextRead>): RunStart | null => {
  if (issue.project) {
    return startsProject(nexts.get(issue.number))
      ? { kind: "pj-auto", issue: issue.number, url: issue.url }
      : null;
  }
  return { kind: "workflow", issue: issue.number, url: issue.url };
};

type Ready = {
  readonly number: number;
  readonly start: RunStart;
  readonly files: readonly FileTouch[];
};

const readyOf = (
  issues: readonly OpenIssue[],
  nexts: ReadonlyMap<number, NextRead>,
): readonly Ready[] =>
  issues.flatMap((issue) => {
    const start = startOf(issue, nexts);
    return start === null ? [] : [{ number: issue.number, start, files: filesOf(issue) }];
  });

type Conflicts = (a: readonly FileTouch[], b: readonly FileTouch[]) => boolean;

const fewestConflictsFirst = (
  ready: readonly Ready[],
  conflicts: Conflicts,
  limit: number,
): readonly Ready[] => {
  const rivals = new Map(
    ready.map((issue) => [
      issue.number,
      numbersOf(ready.filter((other) => other !== issue && conflicts(issue.files, other.files))),
    ]),
  );
  const picked: Ready[] = [];
  let rest = ready;
  while (picked.length < limit) {
    const left = numbersOf(rest);
    const rivalsLeft = ({ number }: Ready): number =>
      [...(rivals.get(number) ?? [])].filter((n) => left.has(n)).length;
    const [next] = rest.toSorted((a, b) => rivalsLeft(a) - rivalsLeft(b) || byNumber(a, b));
    if (next === undefined) {
      break;
    }
    picked.push(next);
    rest = rest.filter(
      (issue) => issue !== next && rivals.get(next.number)?.has(issue.number) !== true,
    );
  }
  return picked;
};

export const OVERTAKEN_LIMIT_MS = 12 * 60 * 60_000;

type HeldFiles = {
  readonly running: readonly (readonly FileTouch[])[];
  readonly lasting: readonly (readonly FileTouch[])[];
};

const startable = (
  ready: readonly Ready[],
  held: HeldFiles,
  settledFiles: readonly string[],
  overtaken: ReadonlyMap<number, number>,
  nowMs: number,
  limit: number,
): readonly RunStart[] => {
  const conflicts: Conflicts = (a, b) => conflictingFiles(a, b, settledFiles).length > 0;
  const sinceOf = ({ number }: Ready): number => overtaken.get(number) ?? Infinity;
  const isOverdue = (issue: Ready): boolean => nowMs - sinceOf(issue) >= OVERTAKEN_LIMIT_MS;
  const picked: Ready[] = [];
  const reserved: (readonly FileTouch[])[] = [];
  const clearOf = (lists: readonly (readonly FileTouch[])[], { files }: Ready): boolean =>
    lists.every((list) => !conflicts(list, files));
  const isFree = (issue: Ready): boolean =>
    clearOf([...held.running, ...held.lasting, ...reserved, ...picked.map((p) => p.files)], issue);
  for (const issue of ready
    .filter(isOverdue)
    .toSorted((a, b) => sinceOf(a) - sinceOf(b) || byNumber(a, b))) {
    if (picked.length < limit && isFree(issue)) {
      picked.push(issue);
    } else if (clearOf([...held.lasting, ...reserved], issue)) {
      reserved.push(issue.files);
    }
  }
  const others = ready.filter((issue) => !isOverdue(issue) && isFree(issue));
  return [...picked, ...fewestConflictsFirst(others, conflicts, limit - picked.length)].map(
    ({ start }) => start,
  );
};

type Rank = "held" | "orphan" | "begun" | "new" | "none";

const rankOf = (issue: OpenIssue, standing: Standing | undefined): Rank => {
  const doing = issue.labels.includes("doing");
  switch (standing) {
    case "running":
    case "elsewhere":
    case "person":
    case "announced":
      return "held";
    case "orphan":
      return "orphan";
    case "silent":
      return "begun";
    case "free":
      return issue.started || doing ? "begun" : "new";
    case "released":
      return issue.started || doing ? "begun" : "none";
    case "out":
      if (issue.inProject) {
        return "none";
      }
      if (doing || (issue.labels.includes("driving") && issue.assignees.length > 0)) {
        return "held";
      }
      return issue.started ? "begun" : "none";
    case undefined:
      return "none";
  }
};

type Picked = {
  readonly starts: readonly Start[];
  readonly shared: readonly RunStart[];
  readonly unpicked: readonly number[];
};

const runsUnderDrive = ({ project, labels }: OpenIssue): boolean =>
  labels.includes("driving") && !labels.includes("ask") && !byHand(project, labels);

const pickedOf = (
  state: TickState,
  round: Round,
  ready: readonly Ready[],
  slots: number,
  overtaken: ReadonlyMap<number, number>,
): Picked => {
  if (slots === 0 || round.deps === "going") {
    return { starts: [], shared: [], unpicked: [] };
  }
  if (round.deps === "start") {
    return { starts: [DEPS_START], shared: [], unpicked: [] };
  }
  const ranks = new Map(
    state.issues.map((issue) => [issue.number, rankOf(issue, round.standings.get(issue.number))]),
  );
  const heldBy = (above: readonly Rank[], picked: readonly RunStart[]): HeldFiles => {
    const started = new Set(picked.map((start) => start.issue));
    const holding = state.issues.filter((issue) =>
      above.includes(ranks.get(issue.number) ?? "none"),
    );
    const isRun = (issue: OpenIssue): boolean => started.has(issue.number) || runsUnderDrive(issue);
    return {
      running: holding.filter(isRun).map(filesOf),
      lasting: holding.filter((issue) => !isRun(issue)).map(filesOf),
    };
  };
  const pick = (
    rank: Rank,
    above: readonly Rank[],
    picked: readonly RunStart[],
    limit: number,
  ): readonly RunStart[] =>
    startable(
      ready.filter((issue) => ranks.get(issue.number) === rank),
      heldBy(above, picked),
      state.settledFiles,
      overtaken,
      state.nowMs,
      limit,
    );
  const starts = pick("orphan", ["held"], [], slots);
  const left = slots - starts.length;
  const limit = left === 0 ? 0 : state.others.reduce((sum, other) => sum + other.free, left);
  const begun = pick("begun", ["held", "orphan"], starts, limit);
  const fresh = pick(
    "new",
    ["held", "orphan", "begun"],
    [...starts, ...begun],
    limit - begun.length,
  );
  const shared = [...begun, ...fresh];
  const sharedNumbers = new Set(shared.map((start) => start.issue));
  return {
    starts,
    shared,
    unpicked: ready
      .map((issue) => issue.number)
      .filter((n) => ranks.get(n) !== "orphan" && !sharedNumbers.has(n)),
  };
};

export const plan = (state: TickState, nexts: ReadonlyMap<number, NextRead>): Plan => {
  const round = roundOf(state);
  const candidates = candidatesOf(state, round);
  const open = numbersOf(candidates);
  const going = round.judged.some((j) => j.outcome === "going");
  const waiting = numbersOf(standingAs(state, round, ["free", "silent"]));
  const overtaken = new Map(
    [...state.overtaken].filter(([issue]: readonly [number, number]) => waiting.has(issue)),
  );
  const ready = readyOf(candidates, nexts);
  const slots =
    round.free === 0
      ? 0
      : round.free + ready.filter(({ number }) => state.unstarted.has(number)).length;
  const { starts, shared, unpicked } = pickedOf(state, round, ready, slots, overtaken);
  return {
    round,
    slots,
    starts,
    shared,
    unpicked,
    passed: new Map(
      [...state.passed].filter(([issue]: readonly [number, number]) => open.has(issue)),
    ),
    overtaken,
    idle: starts.length === 0 && shared.length === 0 && !going,
  };
};

export const stillUnstarted = (
  state: TickState,
  { round }: Plan,
  tried: ReadonlySet<number>,
): ReadonlyMap<number, string> => {
  const open = numbersOf(unblocked(state, round));
  return new Map(
    [...state.unstarted].filter(
      ([issue]: readonly [number, string]) => open.has(issue) && !tried.has(issue),
    ),
  );
};

export const overtakenAfter = (
  planned: Plan,
  started: readonly number[],
  unreached: readonly number[],
  nowMs: number,
): ReadonlyMap<number, number> => {
  const highest = Math.max(...started);
  return new Map([
    ...[...planned.unpicked, ...unreached]
      .filter((issue) => issue < highest)
      .map((issue) => [issue, nowMs] as const),
    ...[...planned.overtaken].filter(
      ([issue]: readonly [number, number]) => !started.includes(issue),
    ),
  ]);
};

const siblingUrl = (url: string, n: number): string => url.replace(/\/[0-9]+$/u, `/${n}`);

const holdWaits = (issues: readonly OpenIssue[]): readonly Wait[] => {
  const holds = new Set(issues.filter((issue) => issue.hold).map((issue) => issue.number));
  const edges: readonly Edge[] = issues.flatMap((issue) =>
    issue.blockedBy.map((by) => ({ blocked: issue.number, by })),
  );
  const blockers = blockersOf(edges);
  const urls = new Map(issues.map((issue) => [issue.number, issue.url]));
  const blocked = new Map<number, readonly string[]>();
  for (const issue of issues.filter((i) => i.inSet).toSorted(byNumber)) {
    for (const hold of holdsOf(blockers, holds, issue.number)) {
      blocked.set(hold, [...(blocked.get(hold) ?? []), issue.url]);
    }
  }
  return [...blocked.keys()]
    .toSorted((a, b) => a - b)
    .map((hold) => ({ why: "hold", url: urls.get(hold) ?? "", blocks: blocked.get(hold) ?? [] }));
};

const projectWaits = (
  candidates: readonly OpenIssue[],
  nexts: ReadonlyMap<number, NextRead>,
): readonly Wait[] =>
  candidates.flatMap((issue): readonly Wait[] => {
    const next = nexts.get(issue.number);
    if (!issue.project || next === undefined || startsProject(next)) {
      return [];
    }
    return "failure" in next
      ? [{ why: "project", url: issue.url, next: "stop", reason: next.failure, issues: [] }]
      : [
          {
            why: "project",
            url: issue.url,
            next: "user",
            reason: next.why,
            issues: next.issues.map((n) => siblingUrl(issue.url, n)),
          },
        ];
  });

const takenWaits = (state: TickState, round: Round): readonly Wait[] =>
  standingAs(state, round, ["person", "announced"])
    .toSorted(byNumber)
    .map((issue) => ({
      why: "taken",
      url: issue.url,
      prs: state.ends.get(issue.number)?.prs ?? [],
    }));

export const cleanupWaits = (targets: readonly CleanupTarget[]): readonly Wait[] =>
  targets
    .filter((target) => target.state === "merged")
    .map((target) => ({
      why: "cleanup",
      target: target.kind === "project" ? target.name : (target.pr?.number ?? target.name),
      url: target.pr?.url ?? null,
    }));

export const dashboardWaitsOf = (
  state: TickState,
  nexts: ReadonlyMap<number, NextRead>,
): readonly Wait[] => [
  ...holdWaits(state.issues),
  ...projectWaits(candidatesOf(state, roundOf(state)), nexts),
];

export const waitsOf = (
  state: TickState,
  nexts: ReadonlyMap<number, NextRead>,
): readonly Wait[] => {
  const round = roundOf(state);
  const unjudged = round.stale.filter((issue) => triedOut(state.tries, issue));
  return [
    ...(unjudged.length === 0
      ? []
      : [{ why: "unjudged", issues: unjudged.map((issue) => issue.url) } as const]),
    ...holdWaits(state.issues),
    ...projectWaits(candidatesOf(state, round), nexts),
    ...takenWaits(state, round),
  ];
};
