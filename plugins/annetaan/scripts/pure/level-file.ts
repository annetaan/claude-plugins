import { splitLines } from "./text.ts";
import {
  MIN_SAMPLE_RUNS,
  parsePhaseLine,
  summarizePhases,
  type ClosedPhase,
  type PhaseSummary,
} from "./phases.ts";
import { summarizeDecisionWaits, type DecisionWaitsSummary } from "./decision-waits.ts";
import type { PrSignal } from "./reverts.ts";
import {
  AGENTS,
  LEVEL_SEATS,
  parseRecordLine,
  SEATS,
  type RecordFields,
  type Seat,
} from "./agent-table.ts";

export const PATH_IN_REPO = ".claude/annetaan-level.md";

export const DEFAULT_LEVEL = "standard";

export type Runner = "agy" | "claude";

export const DEFAULT_RUNNER: Runner = "agy";

const isRunner = (value: string): value is Runner => value === "agy" || value === "claude";

const SOURCE_ORDER = ["file", "default", "override"];

export type LevelFile =
  | {
      readonly invalid: null;
      readonly level: string;
      readonly evaluated: string;
      readonly reviewBy: string;
      readonly runner: Runner;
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

export const parseLevelFile = (text: string): LevelFile => {
  const lines = splitLines(text);
  const close = lines.indexOf("---", 1);
  if (lines[0] !== "---" || close === -1) {
    return { invalid: "no front matter between two --- lines" };
  }
  const fields = new Map<string, string>();
  for (const line of lines.slice(1, close)) {
    const at = line.indexOf(":");
    if (at !== -1) {
      fields.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
    }
  }
  const level = fields.get("level") ?? "";
  if (!Object.hasOwn(LEVEL_SEATS, level)) {
    return { invalid: "level is not standard or high" };
  }
  const evaluated = fields.get("evaluated") ?? "";
  const reviewBy = fields.get("review-by") ?? "";
  if (!isDate(evaluated) || !isDate(reviewBy)) {
    return { invalid: "evaluated and review-by are not both dates as YYYY-MM-DD" };
  }
  const runner = fields.get("runner") ?? DEFAULT_RUNNER;
  if (!isRunner(runner)) {
    return { invalid: "runner is not agy or claude" };
  }
  return { invalid: null, level, evaluated, reviewBy, runner };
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

export const showFields = (
  read: LevelRead,
  override: string | null,
  today: string,
): Readonly<Record<string, unknown>> => {
  let level = DEFAULT_LEVEL;
  let source = "default";
  let evaluated: string | null = null;
  let reviewBy: string | null = null;
  let runner: Runner = DEFAULT_RUNNER;
  let warning: string | null = null;
  if (read.problem !== null) {
    warning = `cannot read origin's default branch: ${read.problem}; level ${DEFAULT_LEVEL} unless overridden`;
  } else if (read.text !== null) {
    const file = parseLevelFile(read.text);
    if (file.invalid !== null) {
      warning = `${read.ref}:${PATH_IN_REPO}: ${file.invalid}; ignored`;
    } else {
      level = file.level;
      source = "file";
      evaluated = file.evaluated;
      reviewBy = file.reviewBy;
      runner = file.runner;
      if (file.reviewBy < today) {
        warning = `${read.ref}:${PATH_IN_REPO}: review-by ${file.reviewBy} has passed; /annetaan:level re-evaluates it`;
      }
    }
  }
  if (override !== null) {
    level = override;
    source = "override";
  }
  return {
    level,
    source,
    ref: read.problem === null ? read.ref : null,
    evaluated,
    reviewBy,
    runner,
    warning,
    line: `level ${level} (${source})`,
    agents: showAgents(level),
    seats: showSeats(level),
  };
};

const SCALE = 100;

export const perTask = (value: number, tasks: number): number | null => {
  if (tasks === 0) {
    return null;
  }
  const x = value / tasks;
  const eighths = x * 8;
  if (Number.isInteger(eighths) && eighths % 2 !== 0) {
    const low = Math.floor(x * SCALE);
    return (low % 2 === 0 ? low : low + 1) / SCALE;
  }
  return Number(x.toFixed(2));
};

export { MIN_SAMPLE_RUNS };

export const sampleNote = (count: number, unit: "run" | "wait" = "run"): string | null =>
  count <= MIN_SAMPLE_RUNS
    ? `only ${count} ${unit}${count === 1 ? "" : "s"}; ten ${unit}s is not enough to compare two designs`
    : null;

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

export type Run = RecordFields & {
  readonly pr: number;
  readonly url: string;
  readonly mergedAt: string;
  readonly reverted: boolean;
  readonly fixWithin14d: boolean;
  readonly phases: readonly ClosedPhase[];
};

export type Group = {
  readonly level: string;
  readonly source: string;
  readonly runs: number;
  readonly tasks: number;
  readonly taskRounds: number;
  readonly integrationRounds: number;
  readonly findings: number;
  readonly sendBacks: number;
  readonly sendBacksPerTask: number | null;
  readonly findingsPerTask: number | null;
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
  readonly reverts: RevertSummary;
  readonly phases: readonly PhaseSummary[];
  readonly decisionWaits: DecisionWaitsSummary;
  readonly unread: readonly Unread[];
};

const rank = (group: Pick<Group, "level" | "source">): readonly [number, number] => [
  Object.keys(LEVEL_SEATS).indexOf(group.level),
  SOURCE_ORDER.indexOf(group.source),
];

type Totals = Omit<
  Group,
  "sendBacks" | "sendBacksPerTask" | "findingsPerTask" | "revertRate" | "fixRate" | "sampleNote"
>;

export const historyGroups = (
  prs: readonly MergedPr[],
  signals: ReadonlyMap<number, PrSignal> = new Map(),
  decisionWaits: DecisionWaitsSummary = summarizeDecisionWaits([], null),
): History => {
  const runs: Run[] = [];
  const unread: Unread[] = [];
  const phaseRuns: (readonly ClosedPhase[])[] = [];
  for (const pr of prs) {
    let last: RecordFields | null = null;
    const phases: ClosedPhase[] = [];
    for (const raw of pr.body.split("\n")) {
      const line = raw.replace(/\r+$/, "");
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
      runs.push({
        pr: pr.number,
        url: pr.url,
        mergedAt: pr.mergedAt,
        ...last,
        reverted: signal?.reverted ?? false,
        fixWithin14d: signal?.fixWithin14d ?? false,
        phases,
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
      taskRounds: 0,
      integrationRounds: 0,
      findings: 0,
      reverted: 0,
      fixWithin14d: 0,
    };
    totals.set(key, {
      ...g,
      runs: g.runs + 1,
      tasks: g.tasks + run.tasks,
      taskRounds: g.taskRounds + run.taskRounds,
      integrationRounds: g.integrationRounds + run.integrationRounds,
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
      const sendBacks = g.taskRounds - g.tasks;
      return {
        ...g,
        sendBacks,
        sendBacksPerTask: perTask(sendBacks, g.tasks),
        findingsPerTask: perTask(g.findings, g.tasks),
        revertRate: perTask(g.reverted, g.runs),
        fixRate: perTask(g.fixWithin14d, g.runs),
        sampleNote: sampleNote(g.runs),
      };
    });
  const reverted = prs.filter((pr) => signals.get(pr.number)?.reverted === true).length;
  const fixWithin14d = prs.filter((pr) => signals.get(pr.number)?.fixWithin14d === true).length;
  const reverts = {
    prs: prs.length,
    reverted,
    revertRate: perTask(reverted, prs.length),
    fixWithin14d,
    fixRate: perTask(fixWithin14d, prs.length),
    sampleNote: sampleNote(prs.length),
  };
  return {
    runs: sorted,
    groups,
    reverts,
    phases: summarizePhases(phaseRuns),
    decisionWaits,
    unread,
  };
};
