import { join } from "node:path";
import { git, run } from "../../../scripts/command.ts";
import { splitLines } from "../../../scripts/pure/text.ts";
import { Failure } from "../../../scripts/status.ts";
import { newestProposal, type OpenPull, proposalBranch } from "./pure/proposal.ts";
import { worktreePrefix } from "../../../scripts/pure/worktree-kind.ts";
import { listedNames, WORKTREES } from "../../../scripts/worktrees.ts";

export type ProposeText = {
  readonly prefix: string;
  readonly path: string;
  readonly subject: string;
  readonly title: string;
  readonly body: string;
};

export type Proposed =
  | {
      readonly kind: "opened";
      readonly branch: string;
      readonly number: number;
      readonly url: string;
    }
  | { readonly kind: "unchanged"; readonly message: string }
  | {
      readonly kind: "exists";
      readonly branch: string;
      readonly number: number;
      readonly url: string;
      readonly message: string;
    }
  | {
      readonly kind: "push-failed" | "create-failed";
      readonly branch: string;
      readonly message: string;
    };

export const openPulls = (main: string, base: string): readonly OpenPull[] => {
  const r = run(
    [
      "gh",
      "pr",
      "list",
      "--state",
      "open",
      "--base",
      base,
      "--limit",
      "100",
      "--json",
      "number,url,headRefName",
    ],
    { cwd: main },
  );
  if (r.code !== 0) {
    throw new Failure(`cannot list the open pull requests into ${base}: ${r.stderr.trim()}`);
  }
  try {
    return JSON.parse(r.stdout) as readonly OpenPull[];
  } catch {
    throw new Failure(`gh pr list printed what is not JSON: ${r.stdout.trim()}`);
  }
};

const viewedPull = (
  wt: string,
  branch: string,
): { readonly number: number; readonly url: string } | null => {
  const view = run(["gh", "pr", "view", branch, "--json", "number,url"], { cwd: wt });
  if (view.code !== 0) {
    return null;
  }
  try {
    return JSON.parse(view.stdout) as { readonly number: number; readonly url: string };
  } catch {
    return null;
  }
};

export const proposalAt = (
  main: string,
  prefix: string,
  name: string,
): { readonly wt: string; readonly branch: string } => {
  const branch = proposalBranch(prefix, name);
  if (branch === null || !listedNames(main, worktreePrefix("propose")).includes(name)) {
    throw new Failure(`${name} is no propose-* worktree of this clone`);
  }
  return { wt: join(main, WORKTREES, name), branch };
};

export const proposeIn = (
  main: string,
  name: string,
  base: string,
  text: ProposeText,
): Proposed => {
  const { prefix, path } = text;
  const { wt, branch } = proposalAt(main, prefix, name);
  git(wt, ["add", "-f", "--", path]);
  const same = run([
    "git",
    "-C",
    wt,
    "diff",
    "--cached",
    "--quiet",
    `refs/remotes/origin/${base}`,
    "--",
    path,
  ]);
  if (same.code === 0) {
    git(wt, ["reset", "--quiet", "--", path]);
    return { kind: "unchanged", message: `${path} is the same as on origin/${base}` };
  }
  if (same.code !== 1) {
    throw new Failure(`git diff --cached failed: ${same.stderr.trim()}`);
  }
  git(wt, ["checkout", "--quiet", "-b", branch]);
  git(wt, ["commit", "--quiet", "-m", text.subject, "--", path]);
  const open = newestProposal(prefix, openPulls(main, base));
  if (open !== null) {
    return {
      kind: "exists",
      branch,
      number: open.number,
      url: open.url,
      message: `pull request #${open.number} from a ${prefix}/* branch is open`,
    };
  }
  const push = run(["git", "-C", wt, "push", "--quiet", "-u", "origin", branch]);
  if (push.code !== 0) {
    return { kind: "push-failed", branch, message: push.stderr.trim() };
  }
  const create = run(
    [
      "gh",
      "pr",
      "create",
      "--base",
      base,
      "--head",
      branch,
      "--title",
      text.title,
      "--body-file",
      text.body,
    ],
    { cwd: wt },
  );
  if (create.code === 0) {
    const url = splitLines(create.stdout.trim()).at(-1) ?? "";
    const number = /\/pull\/(\d+)/.exec(url)?.[1];
    if (number === undefined) {
      throw new Failure(`gh pr create printed no pull request URL: ${create.stdout.trim()}`);
    }
    return { kind: "opened", branch, number: Number(number), url };
  }
  const found = viewedPull(wt, branch);
  return found === null
    ? { kind: "create-failed", branch, message: create.stderr.trim() }
    : { kind: "opened", branch, number: found.number, url: found.url };
};
