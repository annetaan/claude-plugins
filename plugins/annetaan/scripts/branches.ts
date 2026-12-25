import { run } from "./command.ts";

export const isAncestor = (where: string, ancestor: string, ref: string): boolean =>
  run(["git", "-C", where, "merge-base", "--is-ancestor", ancestor, ref]).code === 0;

export const onOrigin = (main: string, branch: string): boolean | null => {
  const result = run([
    "git",
    "-C",
    main,
    "ls-remote",
    "--exit-code",
    "--heads",
    "origin",
    `refs/heads/${branch}`,
  ]);
  if (result.code === 0) {
    return true;
  }
  return result.code === 2 ? false : null;
};
