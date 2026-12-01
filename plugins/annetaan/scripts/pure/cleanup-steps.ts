export type UpdateStep =
  | { readonly action: "none" }
  | { readonly action: "absent" }
  | { readonly action: "current"; readonly sha: string }
  | {
      readonly action: "fast-forward";
      readonly from: string;
      readonly to: string;
      readonly worktree: string | null;
      readonly settles: readonly string[];
    }
  | {
      readonly action: "diverged";
      readonly sha: string;
      readonly to: string;
      readonly worktree: string | null;
    };

export type LocalChange = { readonly path: string; readonly same: boolean };

export type UpdateFacts = {
  readonly tip: string | null;
  readonly target: string;
  readonly tipIsAncestor: boolean;
  readonly holder: string | null;
  readonly local: readonly LocalChange[];
};

export const updateStep = (facts: UpdateFacts): UpdateStep => {
  if (facts.tip === null) {
    return { action: "absent" };
  }
  if (facts.tip === facts.target) {
    return { action: "current", sha: facts.tip };
  }
  if (facts.tipIsAncestor) {
    return {
      action: "fast-forward",
      from: facts.tip,
      to: facts.target,
      worktree: facts.holder,
      settles:
        facts.holder !== null && facts.local.every((c) => c.same)
          ? facts.local.map((c) => c.path)
          : [],
    };
  }
  return { action: "diverged", sha: facts.tip, to: facts.target, worktree: facts.holder };
};

export type BranchFacts = {
  readonly state: string;
  readonly tip: string | null;
  readonly heldOnOrigin: boolean;
};

export type LossFacts = {
  readonly dirty: boolean;
  readonly submodules: boolean;
  readonly branch: BranchFacts | null;
  readonly detached: boolean;
};

const losesCommits = (branch: BranchFacts | null): boolean =>
  branch !== null &&
  (branch.state === "closed" ||
    (branch.state === "no-pr" && branch.tip !== null && !branch.heldOnOrigin));

export const losses = (facts: LossFacts): readonly string[] => [
  ...(facts.dirty ? ["uncommitted"] : []),
  ...(facts.submodules ? ["submodules"] : []),
  ...(facts.detached || losesCommits(facts.branch) ? ["commits"] : []),
];

export const targetKind = (name: string): "run" | "propose" | null => {
  if (/^run-[A-Za-z0-9._-]+$/.test(name)) {
    return "run";
  }
  if (/^propose-[A-Za-z0-9._-]+$/.test(name)) {
    return "propose";
  }
  return null;
};
