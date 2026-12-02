import type { Entry } from "./run-record.ts";

export type PhaseEntry = {
  readonly phase: string;
  readonly start: string;
  readonly end: string | null;
};

export type ClosedPhase = {
  readonly phase: string;
  readonly start: string;
  readonly end: string;
};

export type PhaseBucket = "design" | "implement" | "review" | "integration" | "merge" | "finish";

export type PhaseEvent =
  | { readonly kind: "begin"; readonly entry: Entry }
  | { readonly kind: "design-session" }
  | {
      readonly kind: "prompt";
      readonly promptKind: string;
      readonly scope: string | null;
      readonly round: number | null;
    }
  | { readonly kind: "round"; readonly scope: string; readonly round: number }
  | { readonly kind: "record" };

export type PhaseSummary = {
  readonly phase: PhaseBucket;
  readonly runs: number;
  readonly entries: number;
  readonly totalSeconds: number;
  readonly medianSeconds: number;
  readonly meanSeconds: number;
  readonly sampleNote: string | null;
};

export const MIN_SAMPLE_RUNS = 10;

const BUCKETS: readonly PhaseBucket[] = [
  "design",
  "implement",
  "review",
  "integration",
  "merge",
  "finish",
];

export const isoSeconds = (date: Date): string => date.toISOString().replace(/\.\d{3}Z$/u, "Z");

const isOpen = (entry: PhaseEntry, phase: string): boolean =>
  entry.phase === phase && entry.end === null;

export const openPhase = (
  phases: readonly PhaseEntry[],
  phase: string,
  now: string,
): readonly PhaseEntry[] =>
  phases.some((entry) => isOpen(entry, phase))
    ? phases
    : [...phases, { phase, start: now, end: null }];

export const closePhase = (
  phases: readonly PhaseEntry[],
  phase: string,
  now: string,
): readonly PhaseEntry[] => {
  const at = phases.findLastIndex((entry) => isOpen(entry, phase));
  return at === -1 ? phases : phases.map((entry, i) => (i === at ? { ...entry, end: now } : entry));
};

export const closeOpenPhases = (
  phases: readonly PhaseEntry[],
  now: string,
): readonly PhaseEntry[] =>
  phases.some((entry) => entry.end === null)
    ? phases.map((entry) => (entry.end === null ? { ...entry, end: now } : entry))
    : phases;

const promptPhase = (
  phases: readonly PhaseEntry[],
  kind: string,
  scope: string | null,
  round: number | null,
  now: string,
): readonly PhaseEntry[] => {
  switch (kind) {
    case "design":
      return openPhase(phases, "design", now);
    case "work":
      if (scope === "integration" && round !== null) {
        return openPhase(closeOpenPhases(phases, now), `integration-respond-${round - 1}`, now);
      }
      return scope === null ? phases : openPhase(closeOpenPhases(phases, now), scope, now);
    case "seat":
      return scope === null || round === null
        ? phases
        : openPhase(closePhase(phases, scope, now), `${scope}-round-${round}`, now);
    case "again":
      return scope === null || round === null
        ? phases
        : openPhase(
            closePhase(phases, `${scope}-respond-${round - 1}`, now),
            `${scope}-round-${round}`,
            now,
          );
    case "respond":
      return scope === null || round === null
        ? phases
        : openPhase(closeOpenPhases(phases, now), `${scope}-respond-${round - 1}`, now);
    case "commit":
      return closeOpenPhases(phases, now);
    case "report":
      return openPhase(closeOpenPhases(phases, now), "finish", now);
    default:
      return phases;
  }
};

export const transitionPhase = (
  phases: readonly PhaseEntry[],
  event: PhaseEvent,
  now: string,
): readonly PhaseEntry[] => {
  switch (event.kind) {
    case "begin":
      return event.entry === "standalone" ? openPhase(phases, "design", now) : phases;
    case "design-session":
      return closePhase(phases, "design", now);
    case "prompt":
      return promptPhase(phases, event.promptKind, event.scope, event.round, now);
    case "round":
      return closePhase(phases, `${event.scope}-round-${event.round}`, now);
    case "record":
      return closePhase(phases, "finish", now);
  }
};

export const phaseLine = (entry: ClosedPhase): string =>
  `Phase: ${entry.phase} ${entry.start}..${entry.end}`;

const PHASE_LINE =
  /^Phase: ([a-z0-9-]+) (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\.\.(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)$/u;

export const parsePhaseLine = (line: string): ClosedPhase | null => {
  const found = PHASE_LINE.exec(line);
  if (found === null) {
    return null;
  }
  const [, phase = "", start = "", end = ""] = found;
  const from = Date.parse(start);
  const to = Date.parse(end);
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) {
    return null;
  }
  return { phase, start, end };
};

const BUCKET_OF: readonly (readonly [RegExp, PhaseBucket])[] = [
  [/^design$/u, "design"],
  [/^task-[1-9][0-9]*(?:-respond-[1-9][0-9]*)?$/u, "implement"],
  [/^task-[1-9][0-9]*-round-[1-9][0-9]*$/u, "review"],
  [/^integration(?:-(?:round|respond)-[1-9][0-9]*)?$/u, "integration"],
  [/^merge(?:-(?:round|respond)-[1-9][0-9]*)?$/u, "merge"],
  [/^finish$/u, "finish"],
];

export const phaseBucket = (phase: string): PhaseBucket | null => {
  for (const [pattern, bucket] of BUCKET_OF) {
    if (pattern.test(phase)) {
      return bucket;
    }
  }
  return null;
};

export const phaseDurationSeconds = (entry: ClosedPhase): number =>
  Math.max(0, Math.round((Date.parse(entry.end) - Date.parse(entry.start)) / 1000));

const median = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
};

type BucketRun = { readonly entries: number; readonly seconds: number };

const runsNote = (runs: number): string | null =>
  runs <= MIN_SAMPLE_RUNS
    ? `only ${runs} run${runs === 1 ? "" : "s"}; ten runs is not enough to compare two designs`
    : null;

export const summarizePhases = (
  runs: readonly (readonly ClosedPhase[])[],
): readonly PhaseSummary[] =>
  BUCKETS.flatMap((bucket) => {
    const perRun = runs.flatMap((phases): readonly BucketRun[] => {
      const inBucket = phases.filter((entry) => phaseBucket(entry.phase) === bucket);
      return inBucket.length === 0
        ? []
        : [
            {
              entries: inBucket.length,
              seconds: inBucket.reduce((sum, entry) => sum + phaseDurationSeconds(entry), 0),
            },
          ];
    });
    if (perRun.length === 0) {
      return [];
    }
    const totalSeconds = perRun.reduce((sum, one) => sum + one.seconds, 0);
    return [
      {
        phase: bucket,
        runs: perRun.length,
        entries: perRun.reduce((sum, one) => sum + one.entries, 0),
        totalSeconds,
        medianSeconds: median(perRun.map((one) => one.seconds)),
        meanSeconds: Math.round(totalSeconds / perRun.length),
        sampleNote: runsNote(perRun.length),
      },
    ];
  });
