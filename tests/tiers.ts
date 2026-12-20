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
  "catalogue.sh": "ci",
  "cleanup-project.test.ts": "full",
  "cleanup-steps.test.ts": "ci",
  "cleanup.test.ts": "full",
  "clone-fetch.test.ts": "ci",
  "command.test.ts": "ci",
  "comment-check.test.ts": "ci",
  "comment-markers.test.ts": "ci",
  "comments.test.ts": "full",
  "decision-waits.test.ts": "ci",
  "descriptions.test.ts": "ci",
  "decisions-file.test.ts": "ci",
  "design-review.test.ts": "ci",
  "entry-exits.test.ts": "ci",
  "ex-deps-dashboard.test.ts": "ci",
  "ex-deps-graph.test.ts": "ci",
  "ex-deps-judge.test.ts": "ci",
  "ex-deps-record.test.ts": "ci",
  "ex-deps.test.ts": "full",
  "ex-drive-coordination.test.ts": "ci",
  "ex-drive-deal.test.ts": "ci",
  "ex-drive-let-go.test.ts": "ci",
  "ex-drive-pick.test.ts": "ci",
  "ex-drive-replay.sh": "replay",
  "ex-drive-replay.test.ts": "ci",
  "ex-drive-report.test.ts": "ci",
  "ex-drive.test.ts": "full",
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
  "gh-version.test.ts": "ci",
  "impossible.test.ts": "ci",
  "include-rules.test.ts": "ci",
  "include-share-rules.test.ts": "ci",
  "include-share.test.ts": "full",
  "include.test.ts": "full",
  "issue-body.test.ts": "ci",
  "issue-redraw.test.ts": "full",
  "issue-write.test.ts": "full",
  "judgement-map.sh": "ci",
  "level-file.test.ts": "ci",
  "level.test.ts": "full",
  "locks.test.ts": "full",
  "merge-resolve.test.ts": "full",
  "mise-node.test.ts": "ci",
  "model-check.sh": "model",
  "model-check.test.ts": "model",
  "old-reports.test.ts": "full",
  "order-settings.test.ts": "ci",
  "phases.test.ts": "ci",
  "plugin-version.sh": "ci",
  "plugin-version.test.ts": "full",
  "pmset.test.ts": "ci",
  "pr-humans.test.ts": "full",
  "premises.test.ts": "ci",
  "project-breakage.test.ts": "full",
  "project-check.test.ts": "full",
  "project-cleanup.test.ts": "ci",
  "project-design.test.ts": "full",
  "project-lint.test.ts": "full",
  "project-next.test.ts": "full",
  "project-parent-body.test.ts": "full",
  "project-roadmap.test.ts": "full",
  "project-split.test.ts": "full",
  "project-start.test.ts": "full",
  "project-view.test.ts": "ci",
  "prompt-template.test.ts": "ci",
  "proposal.test.ts": "ci",
  "race-clone-fetch.test.ts": "verify",
  "race-seat.test.ts": "verify",
  "race-worktree-create.test.ts": "verify",
  "references.test.ts": "ci",
  "remote-launcher.test.ts": "ci",
  "reports.test.ts": "ci",
  "repository-comments.sh": "ci",
  "retired-words.test.ts": "ci",
  "reverts.test.ts": "ci",
  "review-file.test.ts": "ci",
  "roadmap-file.test.ts": "ci",
  "role-reads.test.ts": "ci",
  "room-script.test.ts": "full",
  "room.test.ts": "ci",
  "role-words.sh": "ci",
  "role-words.test.ts": "ci",
  "round-file.test.ts": "ci",
  "samples.test.ts": "ci",
  "run-end.test.ts": "full",
  "run-issues.test.ts": "full",
  "run-merge-checks.test.ts": "full",
  "run-merge-cleanup.test.ts": "full",
  "run-merge-flags.test.ts": "full",
  "run-merge-project.test.ts": "full",
  "run-pr.test.ts": "full",
  "run-start.test.ts": "full",
  "run-steps.test.ts": "ci",
  "run-sync.test.ts": "full",
  "run-worktree.test.ts": "full",
  "settings-file.test.ts": "ci",
  "spare-run.test.ts": "full",
  "split-file.test.ts": "ci",
  "start-gh.test.ts": "full",
  "text.test.ts": "ci",
  "tiers.test.ts": "ci",
  "ts.test.ts": "ci",
  "uncommitted.test.ts": "full",
  "workflow-timeouts.test.ts": "ci",
  "workflow-triggers.test.ts": "ci",
  "worktree-create.test.ts": "full",
  "worktree-list.test.ts": "ci",
  "worktree-propose.test.ts": "full",
  "worktree-submodules.test.ts": "full",
};

const VERIFY_PREFIXES: readonly string[] = [
  "plugins/annetaan/scripts/lock.ts",
  "plugins/annetaan/scripts/clock.ts",
  "plugins/annetaan/scripts/fetch.ts",
  "plugins/annetaan/scripts/worktree",
];

const QUINT_PREFIX = ".github/actions/quint-evaluator/";

const MODEL_PREFIXES: readonly string[] = ["tests/model-", QUINT_PREFIX];

const REPLAY_PREFIXES: readonly string[] = [
  QUINT_PREFIX,
  "tests/ex-drive-replay",
  "plugins/annetaan/skills/ex-drive/scripts/pure/",
  ...["comment-markers", "deps-dashboard", "deps-graph", "drive-terminal", "room", "text"].map(
    (name) => `plugins/annetaan/scripts/pure/${name}.ts`,
  ),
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
  verify: changed.some((path) => startsWithAny(path, VERIFY_PREFIXES)),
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
