import { createHash } from "node:crypto";
import {
  blockersOf,
  conflictingFiles,
  holdsOf,
  type Edge,
} from "../../../../scripts/pure/deps-graph.ts";
import type { FileTouch } from "../../../../scripts/pure/deps-record.ts";
import type { Next } from "../../../../scripts/pure/project-view.ts";
import { assignedTo, byHand, sameLogin } from "./claim.ts";
import type { Member, RunStart } from "./deal.ts";
import { DEPS_START, type DriveTerminal, type Start } from "./herdr.ts";
import type { ReturnOutcome } from "./return-comment.ts";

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
  readonly lastStale: string | null;
  readonly login: string;
  readonly deadTakeoverIssues: ReadonlyMap<number, ReadonlySet<string>>;
  readonly ownHeartbeatIssues: ReadonlySet<number>;
  readonly depsLocked: boolean;
  readonly others: readonly Member[];
  readonly passed: ReadonlyMap<number, number>;
  readonly contested: ReadonlyMap<number, ReadonlySet<string>>;
  readonly settledFiles: readonly string[];
};

export type NextRead = Next | { readonly failure: string };

export type Judged = { readonly terminal: DriveTerminal; readonly outcome: Outcome };

export type DepsPhase = "start" | "going" | "pick";

export type Round = {
  readonly judged: readonly Judged[];
  readonly free: number;
  readonly deps: DepsPhase;
  readonly held: ReadonlySet<number>;
  readonly otherHeld: ReadonlySet<number>;
  readonly takenByHand: ReadonlySet<number>;
  readonly ownOrphans: ReadonlySet<number>;
  readonly yielding: ReadonlySet<number>;
  readonly returning: ReadonlySet<number>;
  readonly announced: ReadonlySet<number>;
  readonly selfManual: ReadonlySet<number>;
  readonly released: ReadonlySet<number>;
  readonly stale: readonly OpenIssue[];
};

export type Plan = {
  readonly round: Round;
  readonly starts: readonly Start[];
  readonly shared: readonly RunStart[];
  readonly passed: ReadonlyMap<number, number>;
  readonly idle: boolean;
  readonly staleHash: string;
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

const takenFrom = (
  contested: ReadonlyMap<number, ReadonlySet<string>>,
  issue: number,
  login: string,
): boolean => contested.get(issue)?.has(login.toLowerCase()) === true;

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

const depsPhase = (
  judged: readonly Judged[],
  stale: readonly OpenIssue[],
  state: TickState,
): DepsPhase => {
  if (state.depsLocked || judged.some((j) => j.terminal.kind === "deps" && j.outcome === "going")) {
    return "going";
  }
  if (stale.length === 0) {
    return "pick";
  }
  return staleHashOf(stale) === state.lastStale ? "pick" : "start";
};

const numbersOf = (issues: readonly OpenIssue[]): ReadonlySet<number> =>
  new Set(issues.map((issue) => issue.number));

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
  const held: ReadonlySet<number> = new Set(
    judged.flatMap((j) =>
      j.terminal.issue !== null && holdsIssue(j.outcome) ? [j.terminal.issue] : [],
    ),
  );
  const released: ReadonlySet<number> = new Set(
    judged.flatMap((j) =>
      j.terminal.issue !== null && j.outcome === "released" ? [j.terminal.issue] : [],
    ),
  );
  const dead = (issue: OpenIssue, assignee: string): boolean =>
    state.deadTakeoverIssues.get(issue.number)?.has(assignee.toLowerCase()) === true;
  const manual = (issue: OpenIssue): boolean => byHand(issue.project, issue.labels);
  const driven = (issue: OpenIssue): boolean => issue.labels.includes("driving") && !manual(issue);
  const inSet = state.issues.filter((issue) => issue.inSet);
  const otherHeld = numbersOf(
    inSet.filter((issue) =>
      issue.assignees.some((a) => !sameLogin(a, state.login) && (manual(issue) || !dead(issue, a))),
    ),
  );
  const mine = (issue: OpenIssue): boolean => assignedTo(issue.assignees, state.login);
  const fromSelf = (issue: OpenIssue): boolean =>
    takenFrom(state.contested, issue.number, state.login);
  const announced = numbersOf(
    inSet.filter(
      (issue) =>
        !otherHeld.has(issue.number) &&
        !mine(issue) &&
        (fromSelf(issue) || (issue.assignees.length === 0 && state.contested.has(issue.number))),
    ),
  );
  const ownCandidates = inSet.filter(
    (issue) =>
      mine(issue) &&
      !held.has(issue.number) &&
      !otherHeld.has(issue.number) &&
      !released.has(issue.number),
  );
  const ownListed = ownCandidates.filter(
    (issue) => driven(issue) && state.ownHeartbeatIssues.has(issue.number),
  );
  const ownOrphans = numbersOf(ownListed.filter((issue) => !fromSelf(issue)));
  const yielding = numbersOf(ownListed.filter(fromSelf));
  const returning = numbersOf(
    state.issues.filter(
      (issue) =>
        issue.labels.includes("ask") &&
        driven(issue) &&
        mine(issue) &&
        state.ownHeartbeatIssues.has(issue.number) &&
        !held.has(issue.number) &&
        !released.has(issue.number),
    ),
  );
  const selfManual = numbersOf(ownCandidates.filter((issue) => !ownOrphans.has(issue.number)));
  const goingRuns = judged.filter(
    (j) => j.terminal.kind !== "deps" && j.outcome === "going",
  ).length;
  const stale = state.issues.filter((issue) => isStale(issue) && !held.has(issue.number));
  return {
    judged,
    free: Math.max(0, state.runs - goingRuns),
    deps: depsPhase(judged, stale, state),
    held,
    otherHeld,
    takenByHand: numbersOf(
      state.issues.filter((issue) => manual(issue) && issue.labels.includes("driving")),
    ),
    ownOrphans,
    yielding,
    returning,
    announced,
    selfManual,
    released,
    stale,
  };
};

export const candidatesOf = (state: TickState, round: Round): readonly OpenIssue[] =>
  state.issues
    .filter(
      (issue) =>
        issue.inSet &&
        issue.blockedBy.length === 0 &&
        !round.held.has(issue.number) &&
        !round.otherHeld.has(issue.number) &&
        !round.selfManual.has(issue.number) &&
        !round.announced.has(issue.number) &&
        !round.released.has(issue.number) &&
        !isStale(issue),
    )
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

const filesOf = (issue: OpenIssue | undefined): readonly FileTouch[] => issue?.record?.files ?? [];

const startOf = (issue: OpenIssue, nexts: ReadonlyMap<number, NextRead>): RunStart | null => {
  if (issue.project) {
    return startsProject(nexts.get(issue.number))
      ? { kind: "pj-auto", issue: issue.number, url: issue.url }
      : null;
  }
  return byHand(issue.project, issue.labels)
    ? null
    : { kind: "workflow", issue: issue.number, url: issue.url };
};

export const startable = (
  candidates: readonly OpenIssue[],
  nexts: ReadonlyMap<number, NextRead>,
  heldFiles: readonly (readonly FileTouch[])[],
  settledFiles: readonly string[],
  limit: number,
): readonly RunStart[] => {
  const starts: RunStart[] = [];
  const taken: (readonly FileTouch[])[] = [...heldFiles];
  for (const issue of candidates) {
    const start = startOf(issue, nexts);
    if (starts.length >= limit) {
      break;
    }
    if (
      start !== null &&
      taken.every((files) => conflictingFiles(files, filesOf(issue), settledFiles).length === 0)
    ) {
      starts.push(start);
      taken.push(filesOf(issue));
    }
  }
  return starts;
};

export const staleHashOf = (stale: readonly OpenIssue[]): string =>
  createHash("sha256")
    .update(
      stale
        .map((issue) => `${issue.number}:${issue.fingerprint}`)
        .toSorted()
        .join("\n"),
    )
    .digest("hex");

type Picked = { readonly starts: readonly Start[]; readonly shared: readonly RunStart[] };

const pickedOf = (
  state: TickState,
  nexts: ReadonlyMap<number, NextRead>,
  round: Round,
  candidates: readonly OpenIssue[],
): Picked => {
  if (round.free === 0 || round.deps === "going") {
    return { starts: [], shared: [] };
  }
  if (round.deps === "start") {
    return { starts: [DEPS_START], shared: [] };
  }
  const byNo = new Map(state.issues.map((issue) => [issue.number, issue]));
  const filesHeldBy = (numbers: Iterable<number>): readonly (readonly FileTouch[])[] =>
    [...numbers].map((n) => filesOf(byNo.get(n)));
  const heldFiles = filesHeldBy([
    ...round.held,
    ...round.otherHeld,
    ...round.selfManual,
    ...round.announced,
  ]);
  const starts = startable(
    candidates.filter((issue) => round.ownOrphans.has(issue.number)),
    nexts,
    heldFiles,
    state.settledFiles,
    round.free,
  );
  const left = round.free - starts.length;
  const shared = startable(
    candidates.filter((issue) => !round.ownOrphans.has(issue.number)),
    nexts,
    [...heldFiles, ...filesHeldBy(round.ownOrphans)],
    state.settledFiles,
    left === 0 ? 0 : state.others.reduce((sum, other) => sum + other.free, left),
  );
  return { starts, shared };
};

export const plan = (state: TickState, nexts: ReadonlyMap<number, NextRead>): Plan => {
  const round = roundOf(state);
  const candidates = candidatesOf(state, round);
  const open = numbersOf(candidates);
  const going = round.judged.some((j) => j.outcome === "going");
  const { starts, shared } = pickedOf(state, nexts, round, candidates);
  return {
    round,
    starts,
    shared,
    passed: new Map(
      [...state.passed].filter(([issue]: readonly [number, number]) => open.has(issue)),
    ),
    idle: starts.length === 0 && shared.length === 0 && !going,
    staleHash: staleHashOf(round.stale),
  };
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
  state.issues
    .filter(
      (issue) =>
        issue.inSet &&
        (byHand(issue.project, issue.labels) ||
          round.announced.has(issue.number) ||
          round.selfManual.has(issue.number)) &&
        !round.held.has(issue.number) &&
        !round.otherHeld.has(issue.number) &&
        !round.released.has(issue.number),
    )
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
  return [
    ...(round.stale.length === 0
      ? []
      : [{ why: "unjudged", issues: round.stale.map((issue) => issue.url) } as const]),
    ...holdWaits(state.issues),
    ...projectWaits(candidatesOf(state, round), nexts),
    ...takenWaits(state, round),
  ];
};
