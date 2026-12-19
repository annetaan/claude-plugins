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
  readonly starts: readonly Start[];
  readonly shared: readonly RunStart[];
  readonly passed: ReadonlyMap<number, number>;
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
    state.issues.map((issue) => [issue.number, standingOf(issue, holds)] as const),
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

export const candidatesOf = (state: TickState, round: Round): readonly OpenIssue[] =>
  standingAs(state, round, ["free", "orphan", "silent"])
    .filter((issue) => issue.blockedBy.length === 0 && !isStale(issue))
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
  const ranks = new Map(
    state.issues.map((issue) => [issue.number, rankOf(issue, round.standings.get(issue.number))]),
  );
  const filesIn = (...wanted: readonly Rank[]): readonly (readonly FileTouch[])[] =>
    state.issues.filter((issue) => wanted.includes(ranks.get(issue.number) ?? "none")).map(filesOf);
  const pick = (rank: Rank, above: readonly Rank[], limit: number): readonly RunStart[] =>
    startable(
      candidates.filter((issue) => ranks.get(issue.number) === rank),
      nexts,
      filesIn(...above),
      state.settledFiles,
      limit,
    );
  const starts = pick("orphan", ["held"], round.free);
  const left = round.free - starts.length;
  const limit = left === 0 ? 0 : state.others.reduce((sum, other) => sum + other.free, left);
  const begun = pick("begun", ["held", "orphan"], limit);
  const fresh = pick("new", ["held", "orphan", "begun"], limit - begun.length);
  return { starts, shared: [...begun, ...fresh] };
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
