export type Tier = "ci" | "full" | "verify" | "model" | "replay";
export type Mode = "ci" | "pr" | "default" | "full" | "all";
export type Touched = {
  readonly verify: boolean;
  readonly model: boolean;
  readonly replay: boolean;
};

export const TIERS: Readonly<Record<string, Tier>> = {
  "agent-pins.test.ts": "ci",
  "agent-table.test.ts": "ci",
  "agy-agent.test.ts": "full",
  "arguments.test.ts": "ci",
  "catalogue.sh": "ci",
  "cleanup-steps.test.ts": "ci",
  "cleanup.test.ts": "full",
  "clone-fetch.test.ts": "ci",
  "command.test.ts": "ci",
  "comment-check.test.ts": "ci",
  "comment-markers.test.ts": "ci",
  "comments.test.ts": "full",
  "deps-dashboard.test.ts": "ci",
  "deps-graph.test.ts": "ci",
  "deps-judge.test.ts": "ci",
  "deps-record.test.ts": "ci",
  "deps.test.ts": "full",
  "descriptions.test.ts": "ci",
  "decisions-file.test.ts": "ci",
  "design-review.test.ts": "ci",
  "drive-coordination.test.ts": "ci",
  "drive-deal.test.ts": "ci",
  "drive-issues-settings-file.test.ts": "ci",
  "drive-issues-settings.test.ts": "full",
  "drive-let-go.test.ts": "ci",
  "drive-loop.test.ts": "ci",
  "drive-memory.test.ts": "ci",
  "drive-move.test.ts": "ci",
  "drive-pick.test.ts": "ci",
  "drive-replay.sh": "replay",
  "drive-replay.test.ts": "ci",
  "drive-report.test.ts": "ci",
  "drive.test.ts": "full",
  "entry-exits.test.ts": "ci",
  "exclude.test.ts": "full",
  "explain-comment.test.ts": "ci",
  "explain.test.ts": "full",
  "fake-commands.test.ts": "ci",
  "flow-begin.test.ts": "full",
  "flow-decisions.test.ts": "full",
  "flow-entry.test.ts": "full",
  "flow-find.test.ts": "full",
  "flow-impossible.test.ts": "full",
  "flow-lint.test.ts": "full",
  "flow-mentions.test.ts": "full",
  "flow-merge.test.ts": "full",
  "flow-prompt.test.ts": "full",
  "flow-record.test.ts": "full",
  "flow-review.test.ts": "full",
  "flow-round.test.ts": "full",
  "flow-seat.test.ts": "full",
  "fs.test.ts": "ci",
  "gh-version.test.ts": "ci",
  "impossible.test.ts": "ci",
  "include-rules.test.ts": "ci",
  "include-share-rules.test.ts": "ci",
  "include-share.test.ts": "full",
  "include.test.ts": "full",
  "issue-body.test.ts": "ci",
  "issue-cut.test.ts": "full",
  "issue-write.test.ts": "full",
  "judgement-map.sh": "ci",
  "locks.test.ts": "full",
  "merge-resolve.test.ts": "full",
  "mise-node.test.ts": "ci",
  "model-check.sh": "model",
  "model-check.test.ts": "model",
  "old-reports.test.ts": "full",
  "phases.test.ts": "ci",
  "plugin-copy.test.ts": "ci",
  "plugin-scripts.test.ts": "ci",
  "plugin-version.sh": "ci",
  "plugin-version.test.ts": "full",
  "pmset.test.ts": "ci",
  "pr-checks.test.ts": "ci",
  "pr-humans.test.ts": "full",
  "planned-issue-lint.test.ts": "full",
  "planned-issue-roadmap.test.ts": "full",
  "planned-issue-view.test.ts": "ci",
  "prompt-kinds.test.ts": "ci",
  "prompt-template.test.ts": "ci",
  "proposal.test.ts": "ci",
  "race-clone-fetch.test.ts": "verify",
  "race-seat.test.ts": "verify",
  "race-worktree-create.test.ts": "verify",
  "references.test.ts": "ci",
  "remote-launcher.test.ts": "ci",
  "reports.test.ts": "ci",
  "repository-comments.sh": "ci",
  "reverts.test.ts": "ci",
  "review-file.test.ts": "ci",
  "roadmap-file.test.ts": "ci",
  "role-reads.test.ts": "ci",
  "room-script.test.ts": "full",
  "room.test.ts": "ci",
  "role-words.sh": "ci",
  "role-words.test.ts": "ci",
  "round-file.test.ts": "ci",
  "run-history.test.ts": "ci",
  "run-record.test.ts": "ci",
  "samples.test.ts": "ci",
  "settings-file.test.ts": "ci",
  "settings-show.test.ts": "ci",
  "settings.test.ts": "full",
  "spare-run.test.ts": "full",
  "text.test.ts": "ci",
  "tiers.test.ts": "ci",
  "ts.test.ts": "ci",
  "uncommitted.test.ts": "full",
  "version.test.ts": "ci",
  "workflow-timeouts.test.ts": "ci",
  "workflow-triggers.test.ts": "ci",
  "worktree-create.test.ts": "full",
  "worktree-kind.test.ts": "ci",
  "worktree-list.test.ts": "ci",
  "worktree-propose.test.ts": "full",
  "worktree-start.test.ts": "full",
  "worktree-submodules.test.ts": "full",
};

const VERIFY =
  /^plugins\/[^/]+\/(?:skills\/[^/]+\/)?scripts\/(?:lock\.ts|clock\.ts|fetch\.ts|worktree[^/]*)$/u;

const QUINT_PREFIX = ".github/actions/quint-evaluator/";

const MODEL_PREFIXES: readonly string[] = ["tests/model-", QUINT_PREFIX];

const REPLAY_PREFIXES: readonly string[] = [
  QUINT_PREFIX,
  "tests/drive-replay",
  "plugins/drive-issues/skills/drive/scripts/pure/",
  ...[
    "arguments",
    "dashboards",
    "deps-dashboard",
    "deps-graph",
    "drive-comments",
    "json",
    "room",
    "skill-labels",
    "stale",
    "text",
    "version",
  ].map((name) => `plugins/drive-issues/scripts/pure/${name}.ts`),
];

export type Selection =
  | { readonly kind: "run"; readonly files: readonly string[] }
  | {
      readonly kind: "stray";
      readonly unlisted: readonly string[];
      readonly missing: readonly string[];
    };

const ALWAYS: Readonly<Record<Mode, readonly Tier[]>> = {
  ci: ["ci"],
  pr: ["ci"],
  default: ["ci", "full"],
  full: ["ci", "full"],
  all: ["ci", "full", "verify"],
};

const WHEN_TOUCHED: Readonly<Record<Mode, readonly (keyof Touched)[]>> = {
  ci: ["model"],
  pr: ["model", "replay"],
  default: ["verify", "model", "replay"],
  full: ["verify"],
  all: [],
};

export const select = (found: readonly string[], mode: Mode, touched: Touched): Selection => {
  const present = new Set(found);
  const unlisted = found.filter((name) => !Object.hasOwn(TIERS, name)).toSorted();
  const missing = Object.keys(TIERS)
    .filter((name) => !present.has(name))
    .toSorted();
  if (unlisted.length > 0 || missing.length > 0) {
    return { kind: "stray", unlisted, missing };
  }
  const taken: readonly Tier[] = [
    ...ALWAYS[mode],
    ...WHEN_TOUCHED[mode].filter((tier) => touched[tier]),
  ];
  const files = Object.entries(TIERS)
    .filter(([, tier]) => taken.includes(tier))
    .map(([name]) => name)
    .toSorted();
  return { kind: "run", files };
};

const startsWithAny = (path: string, prefixes: readonly string[]): boolean =>
  prefixes.some((prefix) => path.startsWith(prefix));

const isQuint = (path: string): boolean => path.endsWith(".qnt") || path === "pnpm-lock.yaml";

export const touchedBy = (changed: readonly string[]): Touched => ({
  verify: changed.some((path) => VERIFY.test(path)),
  model: changed.some((path) => isQuint(path) || startsWithAny(path, MODEL_PREFIXES)),
  replay: changed.some((path) => isQuint(path) || startsWithAny(path, REPLAY_PREFIXES)),
});

export const modeOf = (args: readonly string[]): Mode | null => {
  if (args.length === 0) {
    return "default";
  }
  const [name] = args;
  return args.length === 1 && (name === "ci" || name === "pr" || name === "full" || name === "all")
    ? name
    : null;
};
