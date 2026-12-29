import { DIGIT } from "./text.ts";

export const LEVELS = ["standard", "high"] as const;

export type Level = (typeof LEVELS)[number];

export const isLevel = (word: string): word is Level =>
  (LEVELS as readonly string[]).includes(word);

export const SOURCES = ["file", "override", "default"] as const;

export type Source = (typeof SOURCES)[number];

export const isSource = (word: string): word is Source =>
  (SOURCES as readonly string[]).includes(word);

export const SEATS = ["a", "b"] as const;

export type Seat = (typeof SEATS)[number];

export const isSeat = (word: string): word is Seat => (SEATS as readonly string[]).includes(word);

export type AgentName =
  | "workflow-design"
  | "workflow-approach"
  | "issue-planner"
  | "workflow-worker";

export type ModelEffort = readonly [string, string];

export const LEVEL_SEATS: Readonly<
  Record<Level, { readonly a: ModelEffort; readonly b?: ModelEffort }>
> = {
  standard: { a: ["opus", "high"] },
  high: { a: ["opus", "high"], b: ["fable", "medium"] },
};

export const levelSeats = (level: Level): readonly Seat[] =>
  SEATS.filter((seat) => LEVEL_SEATS[level][seat] !== undefined);

type LevelPairs = Readonly<Record<Level, ModelEffort>>;

export const AGENTS: Readonly<Record<AgentName, LevelPairs>> = {
  "workflow-design": { standard: ["opus", "medium"], high: ["fable", "medium"] },
  "workflow-approach": { standard: ["opus", "medium"], high: ["fable", "medium"] },
  "issue-planner": { standard: ["opus", "medium"], high: ["fable", "medium"] },
  "workflow-worker": { standard: ["opus", "medium"], high: ["opus", "high"] },
};

export const WIDENING_MODEL = "gemini-4-neon-high";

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

export const showAgents = (level: Level): Readonly<Record<string, AgentSetting>> =>
  Object.fromEntries(
    Object.entries(AGENTS).map(([name, pairs]: readonly [string, LevelPairs]) => [
      name,
      withFallback(...pairs[level]),
    ]),
  );

export const showSeats = (level: Level): Readonly<Partial<Record<Seat, AgentSetting>>> =>
  Object.fromEntries(
    SEATS.flatMap((seat) => {
      const found = LEVEL_SEATS[level][seat];
      return found === undefined ? [] : [[seat, withFallback(found[0], found[1])]];
    }),
  );

export const DESIGN_RUNNERS = ["agy", "claude", "none"] as const;

export type DesignRunner = (typeof DESIGN_RUNNERS)[number];

const isDesignRunner = (word: string): word is DesignRunner =>
  (DESIGN_RUNNERS as readonly string[]).includes(word);

export type RecordFields = {
  readonly level: Level;
  readonly source: Source;
  readonly designRunner: DesignRunner;
  readonly tasks: number;
  readonly rounds: number;
  readonly findings: number;
};

const RECORD = new RegExp(
  `^Level: (${LEVELS.join("|")}) \\((${SOURCES.join("|")})\\) · design (${DESIGN_RUNNERS.join("|")}) · tasks (${DIGIT}+) · rounds (${DIGIT}+) · findings (${DIGIT}+)$`,
  "u",
);

export const parseRecordLine = (line: string): RecordFields | null => {
  const found = RECORD.exec(line);
  if (found === null) {
    return null;
  }
  const [, level = "", source = "", designRunner = "", tasks, rounds, findings] = found;
  if (!isLevel(level) || !isSource(source) || !isDesignRunner(designRunner)) {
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
