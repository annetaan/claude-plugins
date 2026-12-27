import { posix } from "node:path";

export type Tier = "quick" | "slow" | "race" | "model" | "replay" | "ffmpeg";
export type Mode = "commit" | "push" | "pull-request" | "runtime" | "main";
export type Touched = {
  readonly race: boolean;
  readonly model: boolean;
  readonly replay: boolean;
};
export type Command = {
  readonly name: string;
  readonly tier: Tier;
  readonly script: string;
  readonly args: readonly string[];
};
export type Sources = { readonly model: readonly string[]; readonly replay: readonly string[] };

export const COMMANDS: readonly Command[] = [
  { name: "tsc", tier: "quick", script: "node_modules/.bin/tsc", args: ["-p", "."] },
  {
    name: "oxlint",
    tier: "quick",
    script: "node_modules/.bin/oxlint",
    args: ["--type-aware", "--deny-warnings"],
  },
  { name: "oxfmt", tier: "quick", script: "node_modules/.bin/oxfmt", args: ["--check"] },
  { name: "plugin-version", tier: "quick", script: "tools/plugin-version.sh", args: [] },
  { name: "role-words", tier: "quick", script: "tools/role-words.sh", args: ["--check"] },
  {
    name: "comments",
    tier: "quick",
    script: "plugins/annetaan/skills/workflow/scripts/comments.sh",
    args: ["--all"],
  },
  { name: "model-check", tier: "model", script: "tools/model-check.sh", args: [] },
  { name: "drive-replay", tier: "replay", script: "tools/drive-replay.sh", args: [] },
];

const TEST_NAME = /^[^.]+(?:\.([^.]+))?\.test\.ts$/u;

export const tierOf = (path: string): Tier | null => {
  const name = TEST_NAME.exec(posix.basename(path));
  if (name === null) {
    return null;
  }
  const [, infix] = name;
  switch (infix) {
    case undefined:
      return "quick";
    case "slow":
    case "race":
    case "model":
    case "ffmpeg":
      return infix;
    default:
      return null;
  }
};

const RACE =
  /^plugins\/[^/]+\/(?:skills\/[^/]+\/)?scripts\/(?:lock\.ts|clock\.ts|fetch\.ts|worktree[^/]*)$/u;

const QUINT_PREFIX = ".github/actions/quint-evaluator/";

export type Selection =
  | {
      readonly kind: "run";
      readonly commands: readonly Command[];
      readonly tests: readonly string[];
    }
  | { readonly kind: "stray"; readonly paths: readonly string[] };

const ALWAYS: Readonly<Record<Mode, readonly Tier[]>> = {
  commit: ["quick"],
  push: ["quick", "slow"],
  "pull-request": ["quick"],
  runtime: ["quick", "slow"],
  main: ["quick", "slow", "race"],
};

const WHEN_TOUCHED: Readonly<Record<Mode, readonly (keyof Touched)[]>> = {
  commit: ["model"],
  push: ["race", "model", "replay"],
  "pull-request": ["model", "replay"],
  runtime: ["race"],
  main: [],
};

export const select = (
  tests: readonly string[],
  plugins: readonly string[],
  mode: Mode,
  touched: Touched,
): Selection => {
  const homes = new Set(["repository", ...plugins].map((group) => `tests/${group}`));
  const stray = tests.filter((path) => !homes.has(posix.dirname(path)) || tierOf(path) === null);
  if (stray.length > 0) {
    return { kind: "stray", paths: stray.toSorted() };
  }
  const taken: readonly Tier[] = [
    ...ALWAYS[mode],
    ...WHEN_TOUCHED[mode].filter((tier) => touched[tier]),
  ];
  return {
    kind: "run",
    commands: COMMANDS.filter(({ tier }) => taken.includes(tier)),
    tests: tests
      .filter((path) => {
        const tier = tierOf(path);
        return tier !== null && taken.includes(tier);
      })
      .toSorted(),
  };
};

const IMPORT = /^(?:import|export) (?!type )[^;]*?from "(\.[^"]+)";/gmu;

export const readBy = (
  entries: readonly string[],
  read: (path: string) => string | null,
): readonly string[] => {
  const reached = new Set(entries);
  for (const path of reached) {
    for (const [, target] of (read(path) ?? "").matchAll(IMPORT)) {
      reached.add(posix.join(posix.dirname(path), target ?? ""));
    }
  }
  return [...reached].toSorted();
};

export const sourcesOf = (
  tests: readonly string[],
  read: (path: string) => string | null,
): Sources => {
  const sourcesIn = (tier: Tier): readonly string[] =>
    readBy(
      [
        ...COMMANDS.filter((command) => command.tier === tier).flatMap(({ script }) =>
          script.endsWith(".sh") ? [script, script.replace(/\.sh$/u, ".ts")] : [script],
        ),
        ...tests.filter((path) => tierOf(path) === tier),
      ],
      read,
    );
  return { model: sourcesIn("model"), replay: sourcesIn("replay") };
};

const isQuint = (path: string): boolean =>
  path.endsWith(".qnt") || path === "pnpm-lock.yaml" || path.startsWith(QUINT_PREFIX);

export const touchedBy = (changed: readonly string[], sources: Sources): Touched => ({
  race: changed.some((path) => RACE.test(path)),
  model: changed.some((path) => isQuint(path) || sources.model.includes(path)),
  replay: changed.some((path) => isQuint(path) || sources.replay.includes(path)),
});

export const modeOf = (args: readonly string[]): Mode | null => {
  if (args.length === 0) {
    return "push";
  }
  const [name] = args;
  return args.length === 1 &&
    (name === "commit" || name === "pull-request" || name === "runtime" || name === "main")
    ? name
    : null;
};
