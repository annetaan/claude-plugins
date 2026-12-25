import { DEPS_TRIES, triesAt, type StaleIssue } from "../../../../scripts/pure/deps-dashboard.ts";
import {
  blockersOf,
  conflictingFiles,
  holdsOf,
  plannedFiles,
  reachOf,
  type Edge,
} from "../../../../scripts/pure/deps-graph.ts";
import type { FileTouch } from "../../../../scripts/pure/deps-record.ts";
import type { SkillEntry } from "../../../../scripts/pure/drive-settings.ts";
import { needsLabel } from "../../../../scripts/pure/skill-labels.ts";
import { versionText, type PluginVersion } from "../../../../scripts/pure/version.ts";
import { assignedTo, byHand, sameLogin } from "./claim.ts";
import type { Member, RunStart } from "./deal.ts";
import { DEPS_START, type DriveTerminal, type Start } from "./herdr.ts";
import { shortFingerprint } from "./memory.ts";
import type { ReturnOutcome } from "./return-comment.ts";
import { resolveSkill } from "./skills.ts";
import { standingOf, takenFrom, type Holds, type Standing } from "./standing.ts";

export type PrRef = { readonly url: string; readonly draft: boolean; readonly state: string };

export type StopComment = { readonly url: string; readonly createdAtMs: number };

export type IssueEnd = {
  readonly number: number;
  readonly url: string;
  readonly open: boolean;
  readonly closedAtMs: number | null;
  readonly prs: readonly PrRef[];
  readonly assignees: readonly string[];
  readonly labels: readonly string[];
  readonly cutAtMs: number | null;
  readonly stopComment: StopComment | null;
};

type SubIssue = {
  readonly login: string | null;
  readonly createdAtMs: number;
  readonly labels: readonly string[];
};

export const cutAtOf = (subIssues: readonly SubIssue[], login: string): number | null => {
  const parts = subIssues.filter(
    (sub) =>
      sameLogin(sub.login, login) && sub.labels.includes("planned") && !sub.labels.includes("ask"),
  );
  return parts.length === 0 ? null : Math.max(...parts.map((part) => part.createdAtMs));
};

export type Outcome =
  | "finished"
  | "released"
  | "cut"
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
  readonly inSet: boolean;
  readonly hold: boolean;
  readonly blockedBy: readonly number[];
  readonly fingerprint: string;
  readonly record: { readonly fingerprint: string; readonly files: readonly FileTouch[] } | null;
  readonly designed: readonly FileTouch[] | null;
  readonly cut: boolean;
};

export type TickState = {
  readonly runs: number;
  readonly terminals: readonly DriveTerminal[];
  readonly ends: ReadonlyMap<number, IssueEnd>;
  readonly shown: Shown;
  readonly issues: readonly OpenIssue[];
  readonly tries: ReadonlyMap<number, StaleIssue>;
  readonly depsStarts: ReadonlyMap<number, StaleIssue>;
  readonly version: PluginVersion;
  readonly depsVersion: PluginVersion | null;
  readonly behind: boolean;
  readonly stopping: boolean;
  readonly login: string;
  readonly silent: ReadonlyMap<string, number | null>;
  readonly depsLocked: boolean;
  readonly others: readonly Member[];
  readonly passed: ReadonlyMap<number, number>;
  readonly contested: ReadonlyMap<number, ReadonlySet<string>>;
  readonly settledFiles: readonly string[];
  readonly skills: readonly SkillEntry[];
  readonly installedSkills: ReadonlySet<string>;
  readonly readySince: ReadonlyMap<number, number>;
  readonly unstarted: ReadonlyMap<number, string>;
  readonly unclosed: ReadonlySet<number>;
  readonly nowMs: number;
};

export type Judged = { readonly terminal: DriveTerminal; readonly outcome: Outcome };

export type DepsPhase = "start" | "going" | "pick";

export type AmbiguousIssue = {
  readonly issue: number;
  readonly url: string;
  readonly labels: readonly string[];
};

export type MissingSkill = {
  readonly issue: number;
  readonly url: string;
  readonly skill: string;
};

export type Round = {
  readonly judged: readonly Judged[];
  readonly free: number;
  readonly deps: DepsPhase;
  readonly standings: ReadonlyMap<number, Standing>;
  readonly takenByHand: ReadonlySet<number>;
  readonly stale: readonly OpenIssue[];
  readonly ambiguous: readonly AmbiguousIssue[];
  readonly missingSkills: readonly MissingSkill[];
};

export type Plan = {
  readonly round: Round;
  readonly slots: number;
  readonly starts: readonly Start[];
  readonly shared: readonly RunStart[];
  readonly passed: ReadonlyMap<number, number>;
  readonly idle: boolean;
};

export type HoldWait = {
  readonly why: "hold";
  readonly url: string;
  readonly blocks: readonly string[];
};

export type Wait =
  | {
      readonly why: "unjudged";
      readonly issues: readonly string[];
      readonly unlabelled: readonly string[];
    }
  | {
      readonly why: "unread";
      readonly issues: readonly string[];
      readonly unlabelled: readonly string[];
      readonly drive: string;
      readonly deps: string | null;
    }
  | HoldWait
  | { readonly why: "taken"; readonly url: string; readonly prs: readonly PrRef[] };

const byNumber = (a: { readonly number: number }, b: { readonly number: number }): number =>
  a.number - b.number;

const isJudged = ({ record, fingerprint }: OpenIssue): boolean =>
  record?.fingerprint === fingerprint;

export const isStale = (issue: OpenIssue, skills: readonly SkillEntry[]): boolean =>
  issue.inSet && (!isJudged(issue) || needsLabel(issue.labels, skills));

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
    (byHand(end.labels) ||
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

export const cutItsIssue = (t: DriveTerminal, end: IssueEnd | undefined): boolean =>
  end !== undefined && end.open && end.cutAtMs !== null && end.cutAtMs >= t.createdMs;

const runOutcomeOf = (t: DriveTerminal, end: IssueEnd | undefined, shown: Shown): Outcome => {
  const outcome = sessionOutcomeOf(t, end, shown);
  return isStop(outcome) && cutItsIssue(t, end) ? "cut" : outcome;
};

const isStop = (outcome: Outcome): outcome is ReturnOutcome =>
  outcome === "asks" || outcome === "error" || outcome === "ended" || outcome === "exited";

const sessionOutcomeOf = (t: DriveTerminal, end: IssueEnd | undefined, shown: Shown): Outcome => {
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
  return isStop(outcome) ? outcome : null;
};

const isReleased = (outcome: Outcome): boolean => outcome === "released" || outcome === "cut";

export const holdsIssue = (outcome: Outcome): boolean =>
  outcome !== "finished" && outcome !== "superseded" && !isReleased(outcome);

type Tries = Pick<TickState, "tries" | "depsStarts">;

const triedOut = ({ tries }: Tries, issue: OpenIssue): boolean =>
  triesAt(tries, issue) >= DEPS_TRIES;

const shortened = ({ number, fingerprint }: OpenIssue): Omit<StaleIssue, "tries"> => ({
  number,
  fingerprint: shortFingerprint(fingerprint),
});

const startedOut = ({ depsStarts }: Tries, issue: OpenIssue): boolean =>
  triesAt(depsStarts, shortened(issue)) >= DEPS_TRIES;

const givenUp = (state: Tries, issue: OpenIssue): boolean =>
  triedOut(state, issue) || startedOut(state, issue);

export const depsStartCounted = (
  { issues, depsStarts }: Pick<TickState, "issues" | "depsStarts">,
  { stale }: Pick<Round, "stale">,
): ReadonlyMap<number, StaleIssue> =>
  new Map(
    issues.flatMap((issue) => {
      const text = shortened(issue);
      const tries = triesAt(depsStarts, text) + (stale.includes(issue) ? 1 : 0);
      return tries === 0 ? [] : [[issue.number, { ...text, tries }] as const];
    }),
  );

const depsPhase = (
  judged: readonly Judged[],
  stale: readonly OpenIssue[],
  state: TickState,
): DepsPhase => {
  if (state.depsLocked || judged.some((j) => j.terminal.kind === "deps" && j.outcome === "going")) {
    return "going";
  }
  const closesDeps = judged.some((j) => j.terminal.kind === "deps");
  return !closesDeps && stale.some((issue) => !givenUp(state, issue)) ? "start" : "pick";
};

const numbersOf = (issues: readonly { readonly number: number }[]): ReadonlySet<number> =>
  new Set(issues.map((issue) => issue.number));

const STARTABLE: readonly Standing[] = ["free", "orphan", "silent"];

const isOneOf = (kinds: readonly Standing[], standing: Standing | undefined): boolean =>
  standing !== undefined && kinds.includes(standing);

export const judgedOf = (state: TickState): readonly Judged[] =>
  state.terminals.map((terminal) => ({
    terminal,
    outcome: outcomeOf(
      terminal,
      terminal.issue === null ? undefined : state.ends.get(terminal.issue),
      state.shown,
      state.login,
      state.contested,
    ),
  }));

export const takenByHandOf = (issues: readonly OpenIssue[]): ReadonlySet<number> =>
  numbersOf(issues.filter(({ labels }) => byHand(labels) && labels.includes("driving")));

export const roundOf = (state: TickState): Round => {
  const judged = judgedOf(state);
  const issuesWhere = (holding: (outcome: Outcome) => boolean): ReadonlySet<number> =>
    new Set(
      judged.flatMap((j) =>
        j.terminal.issue !== null && holding(j.outcome) ? [j.terminal.issue] : [],
      ),
    );
  const holds: Holds = {
    login: state.login,
    running: issuesWhere(holdsIssue),
    released: issuesWhere(isReleased),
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
  const startable = state.issues
    .filter(
      ({ number, blockedBy }) =>
        blockedBy.length === 0 && isOneOf(STARTABLE, standings.get(number)),
    )
    .toSorted(byNumber);
  const ambiguous: readonly AmbiguousIssue[] = startable.flatMap(({ number, url, labels }) => {
    const pick = resolveSkill(labels, state.skills);
    return pick.kind === "ambiguous" ? [{ issue: number, url, labels: pick.labels }] : [];
  });
  const handedBack = new Set(ambiguous.map(({ issue }) => issue));
  const stale = state.issues.filter(
    (issue) =>
      isStale(issue, state.skills) &&
      standings.get(issue.number) !== "running" &&
      !handedBack.has(issue.number),
  );
  return {
    judged,
    free: Math.max(0, state.runs - goingRuns),
    deps: depsPhase(judged, stale, state),
    standings,
    takenByHand: takenByHandOf(state.issues),
    stale,
    ambiguous,
    missingSkills: startable.flatMap((issue) => {
      const pick = resolveSkill(issue.labels, state.skills);
      return pick.kind === "skill" &&
        !isStale(issue, state.skills) &&
        !state.installedSkills.has(pick.skill)
        ? [{ issue: issue.number, url: issue.url, skill: pick.skill }]
        : [];
    }),
  };
};

const standingAs = (
  state: TickState,
  round: Round,
  kinds: readonly Standing[],
): readonly OpenIssue[] =>
  state.issues.filter((issue) => isOneOf(kinds, round.standings.get(issue.number)));

const unblocked = (state: TickState, round: Round): readonly OpenIssue[] =>
  standingAs(state, round, STARTABLE).filter((issue) => issue.blockedBy.length === 0);

const without = (
  issues: readonly OpenIssue[],
  left: readonly { readonly issue: number }[],
): readonly OpenIssue[] => {
  const numbers = new Set(left.map(({ issue }) => issue));
  return issues.filter(({ number }) => !numbers.has(number));
};

const startableSomewhere = (state: TickState, round: Round): readonly OpenIssue[] =>
  without(unblocked(state, round), round.ambiguous)
    .filter((issue) => !isStale(issue, state.skills))
    .toSorted(byNumber);

export const candidatesOf = (state: TickState, round: Round): readonly OpenIssue[] =>
  without(startableSomewhere(state, round), round.missingSkills);

export const sharedCandidatesOf = (state: TickState, round: Round): readonly OpenIssue[] =>
  startableSomewhere(state, round).filter(
    (issue) => round.standings.get(issue.number) !== "orphan",
  );

const edgesOf = (issues: readonly OpenIssue[]): readonly Edge[] =>
  issues.flatMap((issue) => issue.blockedBy.map((by) => ({ blocked: issue.number, by })));

const waitersOf = (edges: readonly Edge[]): ReadonlyMap<number, readonly number[]> =>
  new Map(
    [...Map.groupBy(edges, (edge) => edge.by)].map(
      ([by, held]: readonly [number, readonly Edge[]]) =>
        [by, held.map((edge) => edge.blocked)] as const,
    ),
  );

type Ready = {
  readonly number: number;
  readonly unlocks: number;
  readonly start: RunStart;
  readonly files: readonly FileTouch[];
};

const readyOf = (
  issue: OpenIssue,
  skills: readonly SkillEntry[],
  waiters: ReadonlyMap<number, readonly number[]>,
): readonly Ready[] => {
  const { number, url, labels } = issue;
  const pick = resolveSkill(labels, skills);
  return pick.kind === "skill"
    ? [
        {
          number,
          unlocks: reachOf(waiters, number).size,
          start: { kind: "run", issue: number, url, skill: pick.skill },
          files: plannedFiles(issue),
        },
      ]
    : [];
};

type Conflicts = (a: readonly FileTouch[], b: readonly FileTouch[]) => boolean;

const mostUnlocksThenFewestConflicts = (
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
    const [next] = rest.toSorted(
      (a, b) => b.unlocks - a.unlocks || rivalsLeft(a) - rivalsLeft(b) || byNumber(a, b),
    );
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

export const LONG_WAIT_MS = 12 * 60 * 60_000;

type HeldFiles = {
  readonly running: readonly (readonly FileTouch[])[];
  readonly lasting: readonly (readonly FileTouch[])[];
};

type Group = { readonly ready: readonly Ready[]; readonly held: HeldFiles };

const clearOf = (
  lists: readonly (readonly FileTouch[])[],
  { files }: Ready,
  conflicts: Conflicts,
): boolean => lists.every((list) => !conflicts(list, files));

const longWaitOf = (
  ready: readonly Ready[],
  readySince: ReadonlyMap<number, number>,
  nowMs: number,
): Ready | undefined => {
  const sinceOf = ({ number }: Ready): number => readySince.get(number) ?? Infinity;
  return ready
    .filter((issue) => nowMs - sinceOf(issue) >= LONG_WAIT_MS)
    .toSorted((a, b) => sinceOf(a) - sinceOf(b) || byNumber(a, b))[0];
};

const startable = (
  { ready, held }: Group,
  conflicts: Conflicts,
  longWait: Ready | undefined,
  limit: number,
): readonly RunStart[] => {
  const holding = [...held.running, ...held.lasting];
  const waited = ready.filter((issue) => issue === longWait);
  const first = waited.filter((issue) => clearOf(holding, issue, conflicts)).slice(0, limit);
  const others = ready.filter(
    (issue) =>
      issue !== longWait && clearOf([...holding, ...waited.map((w) => w.files)], issue, conflicts),
  );
  return [...first, ...mostUnlocksThenFewestConflicts(others, conflicts, limit - first.length)].map(
    ({ start }) => start,
  );
};

type Rank = "held" | "orphan" | "begun" | "new" | "none";

const waitsForItsParts = ({ cut, blockedBy }: OpenIssue): boolean => cut && blockedBy.length > 0;

const rankOf = (issue: OpenIssue, standing: Standing | undefined): Rank => {
  switch (standing) {
    case "running":
    case "elsewhere":
    case "person":
    case "announced":
      return "held";
    case "orphan":
      return waitsForItsParts(issue) ? "none" : "orphan";
    case "silent":
      return waitsForItsParts(issue) ? "none" : "begun";
    case "free":
      return "new";
    case "out":
      return byHand(issue.labels) ||
        (issue.labels.includes("driving") && issue.assignees.length > 0)
        ? "held"
        : "none";
    case "released":
      return byHand(issue.labels) ? "begun" : "none";
    case undefined:
      return "none";
  }
};

const RANKS_ABOVE: Readonly<Record<Rank, readonly Rank[]>> = {
  held: [],
  orphan: ["held"],
  begun: ["held", "orphan"],
  new: ["held", "orphan", "begun"],
  none: [],
};

type RankIn = (issue: { readonly number: number }) => Rank;

const ranksOf = (state: TickState, round: Round): RankIn => {
  const ranks = new Map(
    state.issues.map((issue) => [issue.number, rankOf(issue, round.standings.get(issue.number))]),
  );
  return ({ number }) => ranks.get(number) ?? "none";
};

const conflictsWith =
  (settledFiles: readonly string[]): Conflicts =>
  (a, b) =>
    conflictingFiles(a, b, settledFiles).length > 0;

type Picked = {
  readonly starts: readonly Start[];
  readonly shared: readonly RunStart[];
};

const runsUnderDrive = ({ labels }: OpenIssue): boolean =>
  labels.includes("driving") && !labels.includes("ask") && !byHand(labels);

const pickedOf = (
  state: TickState,
  round: Round,
  ready: readonly Ready[],
  slots: number,
): Picked => {
  if (state.behind || state.stopping || slots === 0 || round.deps === "going") {
    return { starts: [], shared: [] };
  }
  if (round.deps === "start") {
    return { starts: [DEPS_START], shared: [] };
  }
  const conflicts = conflictsWith(state.settledFiles);
  const rankIn = ranksOf(state, round);
  const groupOf = (rank: Rank): Group => {
    const holding = state.issues.filter((issue) => RANKS_ABOVE[rank].includes(rankIn(issue)));
    return {
      ready: ready.filter((issue) => rankIn(issue) === rank),
      held: {
        running: holding.filter(runsUnderDrive).map(plannedFiles),
        lasting: holding.filter((issue) => !runsUnderDrive(issue)).map(plannedFiles),
      },
    };
  };
  const orphans = groupOf("orphan");
  const begun = groupOf("begun");
  const fresh = groupOf("new");
  const longWait = longWaitOf(
    [begun, fresh].flatMap((group) =>
      group.ready.filter((issue) => clearOf(group.held.lasting, issue, conflicts)),
    ),
    state.readySince,
    state.nowMs,
  );
  const pick = (group: Group, limit: number): readonly RunStart[] =>
    startable(group, conflicts, longWait, limit);
  const starts = pick(orphans, slots);
  const left = slots - starts.length;
  const limit = left === 0 ? 0 : state.others.reduce((sum, other) => sum + other.free, left);
  const begunStarts = pick(begun, limit);
  return { starts, shared: [...begunStarts, ...pick(fresh, limit - begunStarts.length)] };
};

export const plan = (state: TickState): Plan => {
  const round = roundOf(state);
  const candidates = candidatesOf(state, round);
  const open = numbersOf(candidates);
  const going = round.judged.some((j) => j.outcome === "going");
  const waiters = waitersOf(edgesOf(state.issues));
  const ready = candidates.flatMap((issue) => readyOf(issue, state.skills, waiters));
  const slots =
    round.free === 0
      ? 0
      : round.free + ready.filter(({ number }) => state.unstarted.has(number)).length;
  const { starts, shared } = pickedOf(state, round, ready, slots);
  return {
    round,
    slots,
    starts,
    shared,
    passed: new Map(
      [...state.passed].filter(([issue]: readonly [number, number]) => open.has(issue)),
    ),
    idle: starts.length === 0 && shared.length === 0 && !going,
  };
};

export const stillUnstarted = (
  state: TickState,
  { round }: Plan,
  tried: ReadonlySet<number>,
): ReadonlyMap<number, string> => {
  const open = numbersOf(
    without(unblocked(state, round), [...round.ambiguous, ...round.missingSkills]),
  );
  return new Map(
    [...state.unstarted].filter(
      ([issue]: readonly [number, string]) => open.has(issue) && !tried.has(issue),
    ),
  );
};

export type Readiness = "ready" | "unknown" | "over";

export const readinessOf = (
  state: TickState,
  round: Round,
  tried: ReadonlySet<number>,
  started: ReadonlySet<number>,
): ReadonlyMap<number, Readiness> => {
  const ambiguous = new Set(round.ambiguous.map(({ issue }) => issue));
  const readiness = (issue: OpenIssue): Readiness => {
    const standing = round.standings.get(issue.number);
    if (started.has(issue.number)) {
      return "over";
    }
    if (tried.has(issue.number) || state.unclosed.has(issue.number) || standing === "announced") {
      return "unknown";
    }
    if (
      (standing !== "free" && standing !== "silent") ||
      issue.blockedBy.length > 0 ||
      ambiguous.has(issue.number)
    ) {
      return "over";
    }
    return isStale(issue, state.skills) ? "unknown" : "ready";
  };
  return new Map(state.issues.map((issue) => [issue.number, readiness(issue)]));
};

export const holdWaits = (issues: readonly OpenIssue[]): readonly HoldWait[] => {
  const holds = new Set(issues.filter((issue) => issue.hold).map((issue) => issue.number));
  const blockers = blockersOf(edgesOf(issues));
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

const takenWaits = (state: TickState, round: Round): readonly Wait[] =>
  standingAs(state, round, ["person", "announced"])
    .toSorted(byNumber)
    .map((issue) => ({
      why: "taken",
      url: issue.url,
      prs: state.ends.get(issue.number)?.prs ?? [],
    }));

const urlsIn = (
  issues: readonly OpenIssue[],
): { readonly issues: readonly string[]; readonly unlabelled: readonly string[] } => ({
  issues: issues.map(({ url }) => url),
  unlabelled: issues.filter(isJudged).map(({ url }) => url),
});

export const waitsOf = (state: TickState, round: Round): readonly Wait[] => {
  const unjudged = round.stale.filter((issue) => triedOut(state, issue));
  const unread = round.stale.filter((issue) => startedOut(state, issue) && !triedOut(state, issue));
  return [
    ...(unjudged.length === 0 ? [] : [{ why: "unjudged", ...urlsIn(unjudged) } as const]),
    ...(unread.length === 0
      ? []
      : [
          {
            why: "unread",
            ...urlsIn(unread),
            drive: versionText(state.version),
            deps: state.depsVersion === null ? null : versionText(state.depsVersion),
          } as const,
        ]),
    ...holdWaits(state.issues),
    ...takenWaits(state, round),
  ];
};

type IssueLink = { readonly number: number; readonly url: string };

const linkOf = ({ number, url }: OpenIssue): IssueLink => ({ number, url });

export type Holding = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
  readonly waitsOn: readonly string[];
  readonly next: "answer" | "answer-and-finish" | "unlabel" | "finish";
  readonly blocks: readonly IssueLink[];
};

const nextOf = ({ labels, inSet }: OpenIssue): Holding["next"] => {
  if (labels.includes("ask")) {
    return byHand(labels) ? "answer-and-finish" : "answer";
  }
  return byHand(labels) || inSet ? "finish" : "unlabel";
};

type InTheWay = (issue: OpenIssue, candidate: OpenIssue) => boolean;

const inTheWayIn = (state: TickState, round: Round): InTheWay => {
  const conflicts = conflictsWith(state.settledFiles);
  const rankIn = ranksOf(state, round);
  return (issue, candidate) =>
    RANKS_ABOVE[rankIn(candidate)].includes(rankIn(issue)) &&
    conflicts(plannedFiles(issue), plannedFiles(candidate));
};

export const holdingOf = (
  state: TickState,
  round: Round,
  candidates: readonly OpenIssue[],
  runElsewhere: ReadonlySet<number>,
): readonly Holding[] => {
  const inTheWay = inTheWayIn(state, round);
  const movedByADrive = (issue: OpenIssue): boolean => {
    const standing = round.standings.get(issue.number);
    return (
      standing === "running" ||
      runElsewhere.has(issue.number) ||
      (standing === "announced" && issue.assignees.length === 0) ||
      (issue.inSet && runsUnderDrive(issue))
    );
  };
  return state.issues
    .filter((issue) => !movedByADrive(issue))
    .map((issue): Holding => ({
      number: issue.number,
      title: issue.title,
      url: issue.url,
      labels: issue.labels,
      assignees: issue.assignees,
      waitsOn: issue.assignees.filter((assignee) => !sameLogin(assignee, state.login)),
      next: nextOf(issue),
      blocks: candidates.filter((candidate) => inTheWay(issue, candidate)).map(linkOf),
    }))
    .filter(({ blocks }) => blocks.length > 0)
    .toSorted((a, b) => b.blocks.length - a.blocks.length || byNumber(a, b));
};

export type RunWait = {
  readonly issues: readonly IssueLink[];
  readonly runs: readonly IssueLink[];
};

export type StartWait =
  | { readonly on: "deps" }
  | { readonly on: "runs"; readonly waits: readonly RunWait[] };

const NO_DRIVE = { login: "", terminals: [], unclosed: new Set<number>() } as const;

export const sharedRoundOf = (state: TickState): Round => roundOf({ ...state, ...NO_DRIVE });

export const withStarted = (round: Round, started: ReadonlySet<number>): Round => ({
  ...round,
  standings: new Map(
    [...round.standings].map(([issue, standing]: readonly [number, Standing]) => [
      issue,
      started.has(issue) ? "running" : standing,
    ]),
  ),
});

export const runWaitsOf = (
  state: TickState,
  round: Round,
  candidates: readonly OpenIssue[],
  runs: ReadonlySet<number>,
): readonly RunWait[] => {
  const inTheWay = inTheWayIn(state, round);
  const waiting = candidates.toSorted(byNumber).flatMap((candidate): readonly RunWait[] => {
    const ahead = state.issues.filter((issue) => inTheWay(issue, candidate)).toSorted(byNumber);
    return ahead.length > 0 && ahead.every(({ number }) => runs.has(number))
      ? [{ issues: [linkOf(candidate)], runs: ahead.map(linkOf) }]
      : [];
  });
  const byRuns = Map.groupBy(waiting, (wait: RunWait) =>
    wait.runs.map(({ number }) => number).join(" "),
  );
  return [...byRuns.values()].flatMap((group: readonly RunWait[]) => {
    const [first] = group;
    return first === undefined
      ? []
      : [{ issues: group.flatMap(({ issues }) => issues), runs: first.runs }];
  });
};

export const startWaitOf = (
  hasFree: boolean,
  depsRuns: boolean,
  waits: readonly RunWait[],
): StartWait | null => {
  if (!hasFree) {
    return null;
  }
  if (depsRuns) {
    return { on: "deps" };
  }
  return waits.length === 0 ? null : { on: "runs", waits };
};
