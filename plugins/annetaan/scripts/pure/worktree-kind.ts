export const WORKTREE_KINDS = ["run", "propose"] as const;

export type WorktreeKind = (typeof WORKTREE_KINDS)[number];

export const worktreePrefix = (kind: WorktreeKind): string => `${kind}-`;

const NAME = new RegExp(`^(${WORKTREE_KINDS.join("|")})-[A-Za-z0-9._-]+$`, "u");

export const worktreeKind = (name: string): WorktreeKind | null => {
  const found = NAME.exec(name)?.[1];
  return WORKTREE_KINDS.find((kind) => kind === found) ?? null;
};

export const isWorktreeName = (name: string, kind: WorktreeKind): boolean =>
  worktreeKind(name) === kind;
