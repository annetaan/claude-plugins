import { sampleNote } from "./samples.ts";
import { parsePhaseLine, summarizePhases, type ClosedPhase, type PhaseSummary } from "./phases.ts";
import type { LaterFix, PrSignal } from "./reverts.ts";
import { readDesignReview } from "./design-review.ts";
import { frontMatter, SETTINGS_PATH, type FrontMatterEntry } from "./settings-file.ts";
import { countOf } from "./text.ts";
import {
  AGENTS,
  DESIGN_RUNNERS,
  LEVEL_SEATS,
  parseRecordLine,
  SEATS,
  type DesignRunner,
  type RecordFields,
  type Seat,
} from "./agent-table.ts";

export const DEFAULT_LEVEL = "standard";

export type Runner = "agy" | "claude";

export const RUNNER_ROLES = [
  "workflow-design",
  "workflow-design-reviewer",
  "issue-planner",
] as const;

export type RunnerRole = (typeof RUNNER_ROLES)[number];

export type Runners = Readonly<Record<RunnerRole, Runner>>;

export const DEFAULT_RUNNERS: Runners = {
  "workflow-design": "claude",
  "workflow-design-reviewer": "agy",
  "issue-planner": "agy",
};

export type Decisions = "issue" | "pr" | "ask";

export const DEFAULT_DECISIONS: Decisions = "issue";

export const isDecisions = (value: string): value is Decisions =>
  value === "issue" || value === "pr" || value === "ask";

const isRunner = (value: string): value is Runner => value === "agy" || value === "claude";

const isRunnerRole = (value: string): value is RunnerRole =>
  (RUNNER_ROLES as readonly string[]).includes(value);

const SOURCE_ORDER = ["file", "default", "override"];

export type LevelFile =
  | {
      readonly invalid: null;
      readonly level: string;
      readonly evaluated: string;
      readonly reviewBy: string;
      readonly runners: Runners;
      readonly unknownRoles: readonly string[];
      readonly express: boolean;
      readonly decisions: Decisions;
    }
  | { readonly invalid: string };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const isDate = (text: string): boolean => {
  const found = ISO_DATE.exec(text);
  if (found === null) {
    return false;
  }
  const [, year, month, day] = found.map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    return false;
  }
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= days;
};

const parseRunners = (
  fields: ReadonlyMap<string, string>,
  entries: readonly (readonly [string, string])[],
): { readonly runners: Runners; readonly unknownRoles: readonly string[] } | string => {
  if (fields.has("runner")) {
    return "runner is replaced by runners";
  }
  if ((fields.get("runners") ?? "") !== "") {
    return "runners must be a role mapping";
  }
  const given = new Map<RunnerRole, Runner>();
  const unknownRoles = new Set<string>();
  for (const [role, value] of entries) {
    if (!isRunnerRole(role)) {
      unknownRoles.add(role);
      continue;
    }
    if (given.has(role)) {
      return `duplicate runner role: ${role}`;
    }
    if (!isRunner(value)) {
      return `runner for ${role} is not agy or claude`;
    }
    given.set(role, value);
  }
  return {
    runners: { ...DEFAULT_RUNNERS, ...Object.fromEntries(given) },
    unknownRoles: [...unknownRoles],
  };
};

const OWNED_KEYS: ReadonlySet<string> = new Set([
  "level",
  "runners",
  "runner",
  "express",
  "decisions",
  "drive-runs",
  "evaluated",
  "review-by",
]);

const runnerEntries = (
  entry: FrontMatterEntry | undefined,
): readonly (readonly [string, string])[] =>
  (entry?.lines.slice(1) ?? []).flatMap((line) => {
    const at = line.indexOf(":");
    return at === -1 ? [] : [[line.slice(0, at).trim(), line.slice(at + 1).trim()] as const];
  });

export const parseLevelFile = (text: string): LevelFile => {
  const entries = frontMatter(text);
  if (entries === null) {
    return { invalid: "no front matter between two --- lines" };
  }
  const fields = new Map(entries.map((entry) => [entry.key, entry.value]));
  const level = fields.get("level") ?? "";
  if (!Object.hasOwn(LEVEL_SEATS, level)) {
    return { invalid: "level is not standard or high" };
  }
  const evaluated = fields.get("evaluated") ?? "";
  const reviewBy = fields.get("review-by") ?? "";
  if (!isDate(evaluated) || !isDate(reviewBy)) {
    return { invalid: "evaluated and review-by are not both dates as YYYY-MM-DD" };
  }
  const parsed = parseRunners(
    fields,
    runnerEntries(entries.findLast((entry) => entry.key === "runners")),
  );
  if (typeof parsed === "string") {
    return { invalid: parsed };
  }
  const express = fields.get("express") ?? "false";
  if (express !== "true" && express !== "false") {
    return { invalid: "express is not true or false" };
  }
  const decisions = fields.get("decisions") ?? DEFAULT_DECISIONS;
  if (!isDecisions(decisions)) {
    return { invalid: "decisions is not issue, pr or ask" };
  }
  return {
    invalid: null,
    level,
    evaluated,
    reviewBy,
    ...parsed,
    express: express === "true",
    decisions,
  };
};

export type Fallback = { readonly model: string; readonly effort: string };

export type AgentSetting = {
  readonly model: string;
  readonly effort: string;
  readonly fallback: Fallback | null;
};

export const withFallback = (model: string, effort: string): AgentSetting => ({
  model,
  effort,
  fallback: model === "fable" ? { model: "opus", effort } : null,
});

export const showAgents = (level: string): Readonly<Record<string, AgentSetting>> =>
  Object.fromEntries(
    Object.keys(AGENTS).flatMap((name) => {
      const found = AGENTS[name]?.[level];
      return found === undefined ? [] : [[name, withFallback(found[0], found[1])]];
    }),
  );

export const showSeats = (level: string): Readonly<Partial<Record<Seat, AgentSetting>>> =>
  Object.fromEntries(
    SEATS.flatMap((seat) => {
      const found = LEVEL_SEATS[level]?.[seat];
      return found === undefined ? [] : [[seat, withFallback(found[0], found[1])]];
    }),
  );

export type LevelRead =
  | { readonly problem: string }
  | { readonly problem: null; readonly ref: string; readonly text: string | null };

const keptLines = (text: string | null): readonly string[] =>
  (text === null ? null : frontMatter(text))
    ?.filter((entry) => !OWNED_KEYS.has(entry.key))
    .flatMap((entry) => entry.lines) ?? [];

export type DriveRuns = {
  readonly runs: number | null;
  readonly problem: string | null;
  readonly lines: readonly string[];
};

export const parseDriveRuns = (text: string | null): DriveRuns => {
  const entries = ((text === null ? null : frontMatter(text)) ?? []).filter(
    (each) => each.key === "drive-runs",
  );
  const lines = entries.flatMap((each) => each.lines);
  const [entry, ...again] = entries;
  if (entry === undefined) {
    return { runs: null, problem: null, lines };
  }
  if (again.length > 0) {
    return { runs: null, problem: `${SETTINGS_PATH}: drive-runs is given twice`, lines };
  }
  const runs = entry.lines.length === 1 ? countOf(entry.value) : null;
  return {
    runs,
    problem: runs === null ? `${SETTINGS_PATH}: drive-runs is not a whole number from 1` : null,
    lines,
  };
};

export type LevelFields = {
  readonly level: string;
  readonly source: string;
  readonly evaluated: string | null;
  readonly reviewBy: string | null;
  readonly runners: Runners;
  readonly express: boolean;
  readonly decisions: Decisions;
  readonly driveRuns: DriveRuns;
  readonly kept: readonly string[];
  readonly line: string;
  readonly agents: ReturnType<typeof showAgents>;
  readonly seats: ReturnType<typeof showSeats>;
} & (
  | { readonly ref: null; readonly warning: string }
  | { readonly ref: string; readonly warning: string | null }
);

const USABLE_ROLES = `${RUNNER_ROLES.slice(0, -1).join(", ")} or ${RUNNER_ROLES.at(-1)}`;

export const showFields = (
  read: LevelRead,
  override: string | null,
  today: string,
): LevelFields => {
  let level = DEFAULT_LEVEL;
  let source = "default";
  let evaluated: string | null = null;
  let reviewBy: string | null = null;
  let runners: Runners = { ...DEFAULT_RUNNERS };
  let express = false;
  let decisions: Decisions = DEFAULT_DECISIONS;
  let warning: string | null = null;
  if (read.problem === null && read.text !== null) {
    const file = parseLevelFile(read.text);
    if (file.invalid !== null) {
      warning = `${read.ref}:${SETTINGS_PATH}: ${file.invalid}; ignored`;
    } else {
      level = file.level;
      source = "file";
      evaluated = file.evaluated;
      reviewBy = file.reviewBy;
      runners = file.runners;
      express = file.express && file.decisions !== "ask";
      decisions = file.decisions;
      const parts = [
        ...(file.unknownRoles.length === 0
          ? []
          : [`unknown runner role: ${file.unknownRoles.join(", ")}; use ${USABLE_ROLES}`]),
        ...(file.reviewBy < today
          ? [`review-by ${file.reviewBy} has passed; /annetaan:settings re-evaluates it`]
          : []),
      ];
      warning = parts.length === 0 ? null : `${read.ref}:${SETTINGS_PATH}: ${parts.join("; ")}`;
    }
  }
  if (override !== null) {
    level = override;
    source = "override";
  }
  const settled = { level, source };
  const settings = { evaluated, reviewBy, runners, express, decisions };
  const text = read.problem === null ? read.text : null;
  const given = {
    driveRuns: parseDriveRuns(text),
    kept: keptLines(text),
    line: `level ${level} (${source})`,
    agents: showAgents(level),
    seats: showSeats(level),
  };
  return read.problem === null
    ? { ...settled, ref: read.ref, ...settings, warning, ...given }
    : {
        ...settled,
        ref: null,
        ...settings,
        warning: `cannot read origin's default branch: ${read.problem}; level ${DEFAULT_LEVEL} unless overridden`,
        ...given,
      };
};

const SCALE = 100;

export const perRun = (value: number, runs: number): number | null => {
  if (runs === 0) {
    return null;
  }
  const x = value / runs;
  const eighths = x * 8;
  if (Number.isInteger(eighths) && eighths % 2 !== 0) {
    const low = Math.floor(x * SCALE);
    return (low % 2 === 0 ? low : low + 1) / SCALE;
  }
  return Number(x.toFixed(2));
};

export type MergedPr = {
  readonly number: number;
  readonly url: string;
  readonly title: string;
  readonly body: string;
  readonly mergedAt: string;
  readonly mergeCommit: { readonly oid: string } | null;
  readonly headRefName: string;
  readonly labels: readonly { readonly name: string }[];
};

export type Missed = { readonly finding: number; readonly fixedBy: number };

export type DesignReviewCounts = {
  readonly taken: number;
  readonly rejected: number;
  readonly missed: readonly Missed[];
  readonly unread: readonly string[];
};

export type Run = RecordFields & {
  readonly pr: number;
  readonly url: string;
  readonly mergedAt: string;
  readonly reverted: boolean;
  readonly fixWithin14d: boolean;
  readonly phases: readonly ClosedPhase[];
  readonly issue: number | null;
  readonly designReview: DesignReviewCounts | null;
};

export type DesignRunnerGroup = {
  readonly designRunner: DesignRunner;
  readonly runs: number;
  readonly reverted: number;
  readonly revertRate: number | null;
  readonly fixWithin14d: number;
  readonly fixRate: number | null;
  readonly reviewed: number;
  readonly taken: number;
  readonly rejected: number;
  readonly missed: number;
  readonly sampleNote: string | null;
};

export type Group = {
  readonly level: string;
  readonly source: string;
  readonly runs: number;
  readonly tasks: number;
  readonly rounds: number;
  readonly findings: number;
  readonly sendBacks: number;
  readonly sendBacksPerRun: number | null;
  readonly findingsPerRun: number | null;
  readonly reverted: number;
  readonly revertRate: number | null;
  readonly fixWithin14d: number;
  readonly fixRate: number | null;
  readonly sampleNote: string | null;
};

export type RevertSummary = {
  readonly prs: number;
  readonly reverted: number;
  readonly revertRate: number | null;
  readonly fixWithin14d: number;
  readonly fixRate: number | null;
  readonly sampleNote: string | null;
};

export type Unread = { readonly pr: number; readonly line: string };

export type History = {
  readonly runs: readonly Run[];
  readonly groups: readonly Group[];
  readonly designRunners: readonly DesignRunnerGroup[];
  readonly reverts: RevertSummary;
  readonly phases: readonly PhaseSummary[];
  readonly unread: readonly Unread[];
};

const rank = (group: Pick<Group, "level" | "source">): readonly [number, number] => [
  Object.keys(LEVEL_SEATS).indexOf(group.level),
  SOURCE_ORDER.indexOf(group.source),
];

type Totals = Omit<
  Group,
  "sendBacks" | "sendBacksPerRun" | "findingsPerRun" | "revertRate" | "fixRate" | "sampleNote"
>;

const bodyLines = (body: string): readonly string[] =>
  body.split("\n").map((raw) => raw.replace(/\r+$/u, ""));

const CLOSES = /^Closes #([1-9][0-9]*)$/u;

const closesIssue = (body: string): number | null => {
  for (const line of bodyLines(body)) {
    const found = CLOSES.exec(line);
    if (found !== null) {
      return Number(found[1]);
    }
  }
  return null;
};

export const runIssues = (prs: readonly MergedPr[]): readonly number[] => [
  ...new Set(
    prs.flatMap((pr) => {
      const issue = closesIssue(pr.body);
      return issue !== null && bodyLines(pr.body).some((line) => parseRecordLine(line) !== null)
        ? [issue]
        : [];
    }),
  ),
];

const underPath = (file: string, path: string): boolean =>
  file === path || file.startsWith(`${path.replace(/\/+$/u, "")}/`);

const countDesignReview = (
  comment: string | undefined,
  laterFixes: readonly LaterFix[],
): DesignReviewCounts | null => {
  if (comment === undefined) {
    return null;
  }
  const read = readDesignReview(comment);
  if (!read.section) {
    return null;
  }
  const rejected = read.answers.filter((answer) => answer.verdict === "rejected");
  const missed = rejected.flatMap((answer) => {
    const fix = laterFixes.find((one) =>
      one.files.some((file) => answer.paths.some((path) => underPath(file, path))),
    );
    return fix === undefined ? [] : [{ finding: answer.finding, fixedBy: fix.pr }];
  });
  return {
    taken: read.answers.length - rejected.length,
    rejected: rejected.length,
    missed,
    unread: read.malformed,
  };
};

const byDesignRunner = (runs: readonly Run[]): readonly DesignRunnerGroup[] =>
  DESIGN_RUNNERS.flatMap((designRunner) => {
    const mine = runs.filter((run) => run.designRunner === designRunner);
    if (mine.length === 0) {
      return [];
    }
    const reviews = mine.flatMap((run) => (run.designReview === null ? [] : [run.designReview]));
    const reverted = mine.filter((run) => run.reverted).length;
    const fixWithin14d = mine.filter((run) => run.fixWithin14d).length;
    return [
      {
        designRunner,
        runs: mine.length,
        reverted,
        revertRate: perRun(reverted, mine.length),
        fixWithin14d,
        fixRate: perRun(fixWithin14d, mine.length),
        reviewed: reviews.length,
        taken: reviews.reduce((sum, one) => sum + one.taken, 0),
        rejected: reviews.reduce((sum, one) => sum + one.rejected, 0),
        missed: reviews.reduce((sum, one) => sum + one.missed.length, 0),
        sampleNote: sampleNote(mine.length, "run"),
      },
    ];
  });

export const historyGroups = (
  prs: readonly MergedPr[],
  signals: ReadonlyMap<number, PrSignal> = new Map(),
  designComments: ReadonlyMap<number, string> = new Map(),
): History => {
  const runs: Run[] = [];
  const unread: Unread[] = [];
  const phaseRuns: (readonly ClosedPhase[])[] = [];
  for (const pr of prs) {
    let last: RecordFields | null = null;
    const phases: ClosedPhase[] = [];
    for (const line of bodyLines(pr.body)) {
      const found = parseRecordLine(line);
      const phase = parsePhaseLine(line);
      if (found !== null) {
        last = found;
      } else if (phase !== null) {
        phases.push(phase);
      } else if (line.startsWith("Level: ")) {
        unread.push({ pr: pr.number, line });
      }
    }
    if (phases.length > 0) {
      phaseRuns.push(phases);
    }
    if (last !== null) {
      const signal = signals.get(pr.number);
      const issue = closesIssue(pr.body);
      runs.push({
        pr: pr.number,
        url: pr.url,
        mergedAt: pr.mergedAt,
        ...last,
        reverted: signal?.reverted ?? false,
        fixWithin14d: signal?.fixWithin14d ?? false,
        phases,
        issue,
        designReview:
          issue === null
            ? null
            : countDesignReview(designComments.get(issue), signal?.laterFixes ?? []),
      });
    }
  }
  const sorted = runs.toSorted((a, b) =>
    a.mergedAt < b.mergedAt ? -1 : a.mergedAt > b.mergedAt ? 1 : 0,
  );
  const totals = new Map<string, Totals>();
  for (const run of sorted) {
    const key = `${run.level}\0${run.source}`;
    const g = totals.get(key) ?? {
      level: run.level,
      source: run.source,
      runs: 0,
      tasks: 0,
      rounds: 0,
      findings: 0,
      reverted: 0,
      fixWithin14d: 0,
    };
    totals.set(key, {
      ...g,
      runs: g.runs + 1,
      tasks: g.tasks + run.tasks,
      rounds: g.rounds + run.rounds,
      findings: g.findings + run.findings,
      reverted: g.reverted + (run.reverted ? 1 : 0),
      fixWithin14d: g.fixWithin14d + (run.fixWithin14d ? 1 : 0),
    });
  }
  const groups = [...totals.values()]
    .toSorted((a, b) => {
      const [al, as] = rank(a);
      const [bl, bs] = rank(b);
      return al - bl || as - bs;
    })
    .map((g) => {
      const sendBacks = g.rounds - g.tasks;
      return {
        ...g,
        sendBacks,
        sendBacksPerRun: perRun(sendBacks, g.runs),
        findingsPerRun: perRun(g.findings, g.runs),
        revertRate: perRun(g.reverted, g.runs),
        fixRate: perRun(g.fixWithin14d, g.runs),
        sampleNote: sampleNote(g.runs, "run"),
      };
    });
  const reverted = prs.filter((pr) => signals.get(pr.number)?.reverted === true).length;
  const fixWithin14d = prs.filter((pr) => signals.get(pr.number)?.fixWithin14d === true).length;
  const reverts = {
    prs: prs.length,
    reverted,
    revertRate: perRun(reverted, prs.length),
    fixWithin14d,
    fixRate: perRun(fixWithin14d, prs.length),
    sampleNote: sampleNote(prs.length, "run"),
  };
  return {
    runs: sorted,
    groups,
    designRunners: byDesignRunner(sorted),
    reverts,
    phases: summarizePhases(phaseRuns),
    unread,
  };
};
