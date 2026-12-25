import type { Entry } from "./run-record.ts";
import type { Scope } from "./review-file.ts";
import { median, sampleNote } from "./samples.ts";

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

export type PhaseBucket = "design" | "implement" | "review" | "merge" | "finish";

export type PhaseStep = {
  readonly close: "all" | "others" | { readonly phase: string } | null;
  readonly open: string | null;
};

export type PhaseEvent =
  | { readonly kind: "begin"; readonly entry: Entry }
  | { readonly kind: "design-session" }
  | { readonly kind: "prompt"; readonly step: PhaseStep }
  | { readonly kind: "round"; readonly scope: Scope; readonly round: number }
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

const BUCKETS: readonly PhaseBucket[] = ["design", "implement", "review", "merge", "finish"];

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

const closeFor = (
  phases: readonly PhaseEntry[],
  { close, open }: PhaseStep,
  now: string,
): readonly PhaseEntry[] => {
  if (close === null) {
    return phases;
  }
  if (typeof close === "object") {
    return closePhase(phases, close.phase, now);
  }
  return close === "others" && phases.some((entry) => open !== null && isOpen(entry, open))
    ? phases
    : closeOpenPhases(phases, now);
};

const takeStep = (
  phases: readonly PhaseEntry[],
  step: PhaseStep,
  now: string,
): readonly PhaseEntry[] => {
  const closed = closeFor(phases, step, now);
  return step.open === null ? closed : openPhase(closed, step.open, now);
};

export const transitionPhase = (
  phases: readonly PhaseEntry[],
  event: PhaseEvent,
  now: string,
): readonly PhaseEntry[] => {
  switch (event.kind) {
    case "begin":
      return event.entry === "issue" ? openPhase(phases, "design", now) : phases;
    case "design-session":
      return closePhase(phases, "design", now);
    case "prompt":
      return takeStep(phases, event.step, now);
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
  [/^design(?:-review)?$/u, "design"],
  [/^task-[1-9][0-9]*(?:-respond-[1-9][0-9]*)?$/u, "implement"],
  [/^task-[1-9][0-9]*-round-[1-9][0-9]*$/u, "review"],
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

type BucketRun = { readonly entries: number; readonly seconds: number };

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
        sampleNote: sampleNote(perRun.length, "run"),
      },
    ];
  });
