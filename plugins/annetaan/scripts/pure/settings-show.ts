import { showAgents, showSeats } from "./agent-table.ts";
import {
  DEFAULT_DECISIONS,
  DEFAULT_RUNNERS,
  parseSettings,
  RUNNER_ROLES,
  SETTINGS_PATH,
  type Decisions,
  type DriveRuns,
  type Runners,
  type RunSettings,
  type Settings,
  type SkillMap,
} from "./settings-file.ts";

const DEFAULT_LEVEL = "standard";

export type SettingsRead =
  | { readonly problem: string }
  | { readonly problem: null; readonly ref: string; readonly settings: Settings };

type RunFields = {
  readonly level: string;
  readonly source: string;
  readonly evaluated: string | null;
  readonly reviewBy: string | null;
  readonly runners: Runners;
  readonly express: boolean;
  readonly decisions: Decisions;
};

export type SettingsFields = RunFields & {
  readonly driveRuns: DriveRuns;
  readonly skills: SkillMap;
  readonly kept: readonly string[];
  readonly line: string;
  readonly agents: ReturnType<typeof showAgents>;
  readonly seats: ReturnType<typeof showSeats>;
} & (
    | { readonly ref: null; readonly warning: string }
    | { readonly ref: string; readonly warning: string | null }
  );

const USABLE_ROLES = `${RUNNER_ROLES.slice(0, -1).join(", ")} or ${RUNNER_ROLES.at(-1)}`;

const runFields = (run: RunSettings): RunFields =>
  run.kind === "valid"
    ? {
        level: run.level,
        source: "file",
        evaluated: run.evaluated,
        reviewBy: run.reviewBy,
        runners: run.runners,
        express: run.express && run.decisions !== "ask",
        decisions: run.decisions,
      }
    : {
        level: DEFAULT_LEVEL,
        source: "default",
        evaluated: null,
        reviewBy: null,
        runners: DEFAULT_RUNNERS,
        express: false,
        decisions: DEFAULT_DECISIONS,
      };

const warningOf = (run: RunSettings, today: string): string | null => {
  if (run.kind === "absent") {
    return null;
  }
  if (run.kind === "invalid") {
    return `${run.why}; ignored`;
  }
  const parts = [
    ...(run.unknownRoles.length === 0
      ? []
      : [`unknown runner role: ${run.unknownRoles.join(", ")}; use ${USABLE_ROLES}`]),
    ...(run.reviewBy < today
      ? [`review-by ${run.reviewBy} has passed; /annetaan:settings re-evaluates it`]
      : []),
  ];
  return parts.length === 0 ? null : parts.join("; ");
};

export const showFields = (
  read: SettingsRead,
  override: string | null,
  today: string,
): SettingsFields => {
  const { run, driveRuns, skills, kept } =
    read.problem === null ? read.settings : parseSettings(null);
  const { level: ownLevel, source: ownSource, ...fields } = runFields(run);
  const level = override ?? ownLevel;
  const source = override === null ? ownSource : "override";
  const given = {
    driveRuns,
    skills,
    kept,
    line: `level ${level} (${source})`,
    agents: showAgents(level),
    seats: showSeats(level),
  };
  if (read.problem !== null) {
    const warning = `cannot read origin's default branch: ${read.problem}; level ${DEFAULT_LEVEL} unless overridden`;
    return { level, source, ref: null, ...fields, warning, ...given };
  }
  const found = warningOf(run, today);
  const warning = found === null ? null : `${read.ref}:${SETTINGS_PATH}: ${found}`;
  return { level, source, ref: read.ref, ...fields, warning, ...given };
};
