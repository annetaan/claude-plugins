import { join } from "node:path";
import { isAncestor, onOrigin } from "./branches.ts";
import { revParse } from "./clone.ts";
import { ensureIgnored } from "./exclude.ts";
import { git, run } from "./command.ts";
import { fetchBranch } from "./fetch.ts";
import { start } from "./command-line.ts";
import { command, oneOf, required, text, type Form } from "./pure/arguments.ts";
import { Failure, statusLine, stop, type Output } from "./status.ts";
import { setAsideMerge } from "./flow-run.ts";
import { includeIgnored } from "./include-copy.ts";
import {
  isWorktreeName,
  WORKTREE_KINDS,
  type WorktreeKind,
  worktreePrefix,
} from "./pure/worktree-kind.ts";
import {
  addWorktree,
  listedNames,
  located,
  mergeIn,
  removeWorktree,
  WORKTREES,
} from "./worktrees.ts";

const resolveName = (main: string, name: string, kind: WorktreeKind): string => {
  if (!isWorktreeName(name, kind) || !listedNames(main, worktreePrefix(kind)).includes(name)) {
    stop("unknown", `${name} is no ${kind}-* worktree of this clone`);
  }
  return join(main, WORKTREES, name);
};

const create = (base: string, kind: WorktreeKind): string => {
  const main = located();
  if (run(["git", "check-ref-format", "--branch", base]).code !== 0) {
    throw new Failure(`not a valid branch name: ${base}`);
  }
  if (fetchBranch(main, base).code !== 0) {
    if (onOrigin(main, base) === false) {
      stop("base-missing", `origin has no branch ${base}`, { base });
    }
    stop("fetch-failed", `cannot fetch ${base} from origin`, { base });
  }
  const { name, path: wt } = addWorktree(main, kind, `refs/remotes/origin/${base}`);
  const kept = ensureIgnored(main, wt);
  if (kept.status === "stop") {
    removeWorktree(main, wt, false);
    return stop(kept.reason, kept.message, {
      notIgnored: kept.notIgnored,
      ignored: kept.ignored,
      base,
    });
  }
  return statusLine({
    status: "ok",
    main,
    worktree: wt,
    name,
    base,
    head: revParse(wt, "HEAD"),
    ignored: kept.ignored,
    ...includeIgnored(wt),
  });
};

const sync = (name: string, base: string): string => {
  const main = located();
  const wt = resolveName(main, name, "run");
  const out = { base };
  if (run(["git", "-C", wt, "rev-parse", "--verify", "--quiet", "MERGE_HEAD"]).code === 0) {
    stop("unfinished", `${wt} holds an unfinished merge`, out);
  }
  if (git(wt, ["status", "--porcelain"]).trim() !== "") {
    stop("dirty", `${wt} has uncommitted changes`, out);
  }
  if (fetchBranch(main, base).code !== 0) {
    stop("fetch-failed", `cannot fetch ${base} from origin`, out);
  }
  const head = revParse(wt, "HEAD");
  const incoming = `refs/remotes/origin/${base}`;
  if (isAncestor(wt, incoming, "HEAD")) {
    return statusLine({ status: "current", sha: head, ...out });
  }
  const tree = run([
    "git",
    "-C",
    wt,
    "merge-tree",
    "--write-tree",
    "--name-only",
    "HEAD",
    incoming,
  ]);
  if (tree.code !== 0 && tree.code !== 1) {
    throw new Failure(`git merge-tree failed: ${tree.stderr.trim()}`);
  }
  const behind = Number.parseInt(git(wt, ["rev-list", "--count", `HEAD..${incoming}`]).trim(), 10);
  if (tree.code === 0) {
    return statusLine({ status: "clean", sha: head, behind, ...out });
  }
  setAsideMerge(wt);
  const merged = mergeIn(wt, `origin/${base}`);
  if (merged.kind === "conflict") {
    return statusLine({ status: "conflict", start: head, files: merged.files, behind, ...out });
  }
  if (merged.settled.length === 0) {
    throw new Failure(
      `git merge origin/${base} did not stop on the conflicts merge-tree found: it committed ${merged.sha}`,
    );
  }
  return statusLine({
    status: "merged",
    sha: merged.sha,
    start: head,
    settled: merged.settled,
    behind,
    ...out,
  });
};

const FORM: Form<Output> = {
  script: "worktree",
  lead: `Every subcommand prints one JSON object with "status" and exits 0. "stop" carries "reason" and "message".
Exit 1 means a usage error or an unexpected failure.`,
  commands: {
    create: command({
      about: `Fetch origin/<base> and add a detached worktree run-<stamp> or propose-<stamp> on its tip, add
.claude/worktrees/ and work-reports/ to info/exclude when it lacks them, copy into it the ignored files
<MAIN>/.worktreeinclude lists, and print ignored, copied, notIgnored and the unlisted ignored files.`,
      takes: { base: required(text("base")) },
      flags: { "--kind": required(oneOf(WORKTREE_KINDS)) },
      run: (given) => create(given.base, given["--kind"]),
    }),
    sync: command({
      about: `Whether HEAD of the run-* worktree <name> conflicts with origin/<base>; on a conflict, start the merge, and
print merged when the merge-resolver of .claude/annetaan-settings.md settles every conflict. Before that merge
starts, the files of an earlier merge of the run in <name>, merge.md, review/merge-* and drafts/merge-* of its
work directory, move to merges/<n>/ there, <n> the first free number from 1.`,
      takes: { name: required(text("name")), base: required(text("base")) },
      flags: {},
      run: ({ name, base }) => sync(name, base),
    }),
  },
  tail: "",
};

start(import.meta.url, FORM);
