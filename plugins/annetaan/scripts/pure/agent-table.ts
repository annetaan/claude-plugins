import { DIGIT } from "./text.ts";

export const SEATS = ["a", "b"] as const;

export type Seat = (typeof SEATS)[number];

export type ModelEffort = readonly [string, string];

export const LEVEL_SEATS: Readonly<Record<string, Readonly<Partial<Record<Seat, ModelEffort>>>>> = {
  standard: { a: ["opus", "high"] },
  high: { a: ["opus", "high"], b: ["fable", "medium"] },
};

export const AGENTS: Readonly<Record<string, Readonly<Record<string, ModelEffort>>>> = {
  "workflow-design": { standard: ["opus", "medium"], high: ["fable", "medium"] },
  "workflow-design-reviewer": { standard: ["opus", "medium"], high: ["fable", "medium"] },
  "issue-planner": { standard: ["opus", "medium"], high: ["fable", "medium"] },
  "workflow-worker": { standard: ["opus", "medium"], high: ["opus", "high"] },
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

export const DESIGN_RUNNERS = ["agy", "claude", "none"] as const;

export type DesignRunner = (typeof DESIGN_RUNNERS)[number];

export const isDesignRunner = (word: string): word is DesignRunner =>
  (DESIGN_RUNNERS as readonly string[]).includes(word);

export type RecordFields = {
  readonly level: string;
  readonly source: string;
  readonly designRunner: DesignRunner;
  readonly tasks: number;
  readonly rounds: number;
  readonly findings: number;
};

const RECORD = new RegExp(
  `^Level: (${Object.keys(LEVEL_SEATS).join("|")}) \\((file|override|default)\\) · design (${DESIGN_RUNNERS.join("|")}) · tasks (${DIGIT}+) · rounds (${DIGIT}+) · findings (${DIGIT}+)$`,
  "u",
);

export const parseRecordLine = (line: string): RecordFields | null => {
  const found = RECORD.exec(line);
  if (found === null) {
    return null;
  }
  const [, level = "", source = "", designRunner = "", tasks, rounds, findings] = found;
  if (!isDesignRunner(designRunner)) {
    return null;
  }
  return {
    level,
    source,
    designRunner,
    tasks: Number(tasks),
    rounds: Number(rounds),
    findings: Number(findings),
  };
};

export const recordLine = (fields: RecordFields): string =>
  `Level: ${fields.level} (${fields.source}) · design ${fields.designRunner} · tasks ${fields.tasks} · rounds ${fields.rounds} · findings ${fields.findings}`;
