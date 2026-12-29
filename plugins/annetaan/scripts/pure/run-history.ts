import { sampleNote } from "./samples.ts";
import { parsePhaseLine, summarizePhases, type ClosedPhase, type PhaseSummary } from "./phases.ts";
import type { PrSignal } from "./reverts.ts";
import {
  DESIGN_RUNNERS,
  LEVELS,
  parseRecordLine,
  type DesignRunner,
  type Level,
  type RecordFields,
  type Source,
} from "./agent-table.ts";

const SOURCE_ORDER: readonly Source[] = ["file", "default", "override"];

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

export type Run = RecordFields & {
  readonly pr: number;
  readonly url: string;
  readonly mergedAt: string;
  readonly reverted: boolean;
  readonly fixWithin14d: boolean;
  readonly phases: readonly ClosedPhase[];
};

export type DesignRunnerGroup = {
  readonly designRunner: DesignRunner;
  readonly runs: number;
  readonly reverted: number;
  readonly revertRate: number | null;
  readonly fixWithin14d: number;
  readonly fixRate: number | null;
  readonly sampleNote: string | null;
};

export type Group = {
  readonly level: Level;
  readonly source: Source;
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
  LEVELS.indexOf(group.level),
  SOURCE_ORDER.indexOf(group.source),
];

type Totals = Omit<
  Group,
  "sendBacks" | "sendBacksPerRun" | "findingsPerRun" | "revertRate" | "fixRate" | "sampleNote"
>;

const bodyLines = (body: string): readonly string[] =>
  body.split("\n").map((raw) => raw.replace(/\r+$/u, ""));

const byDesignRunner = (runs: readonly Run[]): readonly DesignRunnerGroup[] =>
  DESIGN_RUNNERS.flatMap((designRunner) => {
    const mine = runs.filter((run) => run.designRunner === designRunner);
    if (mine.length === 0) {
      return [];
    }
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
        sampleNote: sampleNote(mine.length, "run"),
      },
    ];
  });

export const historyGroups = (
  prs: readonly MergedPr[],
  signals: ReadonlyMap<number, PrSignal> = new Map(),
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
