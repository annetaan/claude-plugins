import { createHash } from "node:crypto";
import {
  blockersOf,
  holdsOf,
  sharedFiles,
  type Edge,
} from "../../../../scripts/pure/deps-graph.ts";
import type { Next } from "../../../../scripts/pure/project-view.ts";
import { DEPS_START, remoteName, type DriveTerminal, type Start } from "./herdr.ts";

export type PrRef = { readonly url: string; readonly draft: boolean; readonly state: string };

export type IssueEnd = {
  readonly number: number;
  readonly url: string;
  readonly open: boolean;
  readonly closedAtMs: number | null;
  readonly prs: readonly PrRef[];
};

export type Outcome = "finished" | "released" | "going" | "asks" | "error" | "ended" | "exited";

export type Shown = ReadonlySet<string>;

export type OpenIssue = {
  readonly number: number;
  readonly url: string;
  readonly labels: readonly string[];
  readonly project: boolean;
  readonly inSet: boolean;
  readonly hold: boolean;
  readonly blockedBy: readonly number[];
  readonly fingerprint: string;
  readonly record: { readonly fingerprint: string; readonly files: readonly string[] } | null;
};

export type TickState = {
  readonly runs: number;
  readonly terminals: readonly DriveTerminal[];
  readonly ends: ReadonlyMap<number, IssueEnd>;
  readonly shown: Shown;
  readonly issues: readonly OpenIssue[];
  readonly lastStale: string | null;
};

export type NextRead = Next | { readonly failure: string };

export type Judged = { readonly terminal: DriveTerminal; readonly outcome: Outcome };

export type DepsPhase = "start" | "going" | "waits" | "pick";

export type Round = {
  readonly judged: readonly Judged[];
  readonly free: number;
  readonly deps: DepsPhase;
  readonly held: ReadonlySet<number>;
  readonly stale: readonly OpenIssue[];
};

export type Plan = {
  readonly round: Round;
  readonly starts: readonly Start[];
  readonly idle: boolean;
  readonly staleHash: string;
};

export type Wait =
  | {
      readonly why: "asks" | "error" | "ended" | "exited";
      readonly url: string | null;
      readonly terminal: string;
      readonly session: string;
      readonly prs: readonly PrRef[];
    }
  | { readonly why: "unjudged"; readonly issues: readonly string[] }
  | {
      readonly why: "deps";
      readonly terminal: string;
      readonly session: string;
      readonly status: "blocked" | "error";
    }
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

export const outcomeOf = (t: DriveTerminal, end: IssueEnd | undefined, shown: Shown): Outcome => {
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
      default:
        return "going";
    }
  }
  if (over) {
    return "finished";
  }
  return shown.has(t.terminal) ? "exited" : "released";
};

export const holdsIssue = (outcome: Outcome): boolean =>
  outcome !== "finished" && outcome !== "released";

const depsPhase = (judged: readonly Judged[]): DepsPhase => {
  const outcomes = judged.filter((j) => j.terminal.kind === "deps").map((j) => j.outcome);
  if (outcomes.includes("going")) {
    return "going";
  }
  if (outcomes.includes("asks") || outcomes.includes("error")) {
    return "waits";
  }
  return outcomes.includes("finished") ? "pick" : "start";
};

export const roundOf = (state: TickState): Round => {
  const judged: readonly Judged[] = state.terminals.map((terminal) => ({
    terminal,
    outcome: outcomeOf(
      terminal,
      terminal.issue === null ? undefined : state.ends.get(terminal.issue),
      state.shown,
    ),
  }));
  const held: ReadonlySet<number> = new Set(
    judged.flatMap((j) =>
      j.terminal.issue !== null && holdsIssue(j.outcome) ? [j.terminal.issue] : [],
    ),
  );
  const goingRuns = judged.filter(
    (j) => j.terminal.kind !== "deps" && j.outcome === "going",
  ).length;
  return {
    judged,
    free: Math.max(0, state.runs - goingRuns),
    deps: depsPhase(judged),
    held,
    stale: state.issues.filter((issue) => isStale(issue) && !held.has(issue.number)),
  };
};

export const candidatesOf = (state: TickState, round: Round): readonly OpenIssue[] =>
  state.issues
    .filter(
      (issue) =>
        issue.inSet &&
        issue.blockedBy.length === 0 &&
        !round.held.has(issue.number) &&
        !isStale(issue),
    )
    .toSorted(byNumber);

export const parentsToRead = (state: TickState): readonly number[] => {
  const round = roundOf(state);
  return round.free > 0 && (round.deps === "pick" || round.deps === "waits")
    ? candidatesOf(state, round)
        .filter((issue) => issue.project)
        .map((issue) => issue.number)
    : [];
};

const PROJECT_STEPS: readonly string[] = ["split", "doctor", "issue", "project-pr"];

const USER_STEPS: readonly string[] = ["merge-project-pr", "cleanup"];

export const startsProject = (next: NextRead | undefined): boolean =>
  next !== undefined &&
  "next" in next &&
  (PROJECT_STEPS.includes(next.next) || (next.next === "user" && USER_STEPS.includes(next.why)));

const filesOf = (issue: OpenIssue | undefined): readonly string[] => issue?.record?.files ?? [];

const startOf = (issue: OpenIssue, nexts: ReadonlyMap<number, NextRead>): Start | null => {
  if (issue.project) {
    return startsProject(nexts.get(issue.number))
      ? { kind: "pj-auto", issue: issue.number, url: issue.url }
      : null;
  }
  return issue.labels.includes("doing")
    ? null
    : { kind: "workflow", issue: issue.number, url: issue.url };
};

export const startable = (
  candidates: readonly OpenIssue[],
  nexts: ReadonlyMap<number, NextRead>,
  heldFiles: readonly (readonly string[])[],
  limit: number,
): readonly Start[] => {
  const starts: Start[] = [];
  const taken: (readonly string[])[] = [...heldFiles];
  for (const issue of candidates) {
    const start = startOf(issue, nexts);
    if (starts.length >= limit) {
      break;
    }
    if (start !== null && taken.every((files) => sharedFiles(files, filesOf(issue)).length === 0)) {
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

export const plan = (state: TickState, nexts: ReadonlyMap<number, NextRead>): Plan => {
  const round = roundOf(state);
  const staleHash = staleHashOf(round.stale);
  const going = round.judged.some((j) => j.outcome === "going");
  let starts: readonly Start[] = [];
  if (round.free > 0 && round.deps === "start") {
    starts = [DEPS_START];
  } else if (round.free > 0 && round.deps === "pick") {
    const byNo = new Map(state.issues.map((issue) => [issue.number, issue]));
    starts = startable(
      candidatesOf(state, round),
      nexts,
      [...round.held].map((n) => filesOf(byNo.get(n))),
      round.free,
    );
    if (starts.length === 0 && !going && round.stale.length > 0 && staleHash !== state.lastStale) {
      starts = [DEPS_START];
    }
  }
  return { round, starts, idle: starts.length === 0 && !going, staleHash };
};

export const terminalTopic = (t: DriveTerminal): string =>
  t.kind === "deps" ? "ex-deps" : `#${t.issue ?? ""}`;

const siblingUrl = (url: string, n: number): string => url.replace(/\/[0-9]+$/u, `/${n}`);

const terminalWaits = (state: TickState, round: Round, space: string): readonly Wait[] =>
  round.judged.flatMap(({ terminal, outcome }): readonly Wait[] => {
    if (outcome === "going" || outcome === "finished" || outcome === "released") {
      return [];
    }
    const session = remoteName(space, terminalTopic(terminal));
    if (terminal.kind === "deps") {
      return outcome === "asks" || outcome === "error"
        ? [
            {
              why: "deps",
              terminal: terminal.terminal,
              session,
              status: outcome === "asks" ? "blocked" : "error",
            },
          ]
        : [];
    }
    const end = terminal.issue === null ? undefined : state.ends.get(terminal.issue);
    return [
      {
        why: outcome,
        url: end?.url ?? null,
        terminal: terminal.terminal,
        session,
        prs: end?.prs ?? [],
      },
    ];
  });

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
        !issue.project &&
        issue.labels.includes("doing") &&
        !round.held.has(issue.number),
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

export const waitsOf = (
  state: TickState,
  nexts: ReadonlyMap<number, NextRead>,
  space: string,
): readonly Wait[] => {
  const round = roundOf(state);
  return [
    ...terminalWaits(state, round, space),
    ...(round.stale.length === 0
      ? []
      : [{ why: "unjudged", issues: round.stale.map((issue) => issue.url) } as const]),
    ...holdWaits(state.issues),
    ...projectWaits(candidatesOf(state, round), nexts),
    ...takenWaits(state, round),
  ];
};
