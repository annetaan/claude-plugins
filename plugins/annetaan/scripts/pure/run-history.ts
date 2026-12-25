import { sampleNote } from "./samples.ts";
import { parsePhaseLine, summarizePhases, type ClosedPhase, type PhaseSummary } from "./phases.ts";
import type { LaterFix, PrSignal } from "./reverts.ts";
import { readDesignReview } from "./design-review.ts";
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
