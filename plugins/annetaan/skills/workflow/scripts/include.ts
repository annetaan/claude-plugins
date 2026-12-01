import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureIgnored, realPath, worktreeList } from "../../../scripts/clone.ts";
import { git, run } from "../../../scripts/command.ts";
import { fetchBranch, fetchFromOrigin } from "../../../scripts/fetch.ts";
import { unlock, waitLock } from "../../../scripts/lock.ts";
import { entry, Failure, stop, statusLine, UsageError } from "../../../scripts/status.ts";
import { includeIgnored, survey } from "./include-copy.ts";
import { proposeIn } from "./proposals.ts";
import {
  type LineChanges,
  lineChanges,
  type ListedPull,
  localState,
  newestShared,
  SHARE_PREFIX,
  shareBody,
  shareState,
} from "./pure/include-share.ts";
import { LIST, pattern } from "./pure/include-rules.ts";
import { proposalName } from "./pure/proposal.ts";
import { addWorktree, listedNames, located, removeWorktree, WORKTREES } from "./worktrees.ts";

const USAGE = `usage: include.sh remember <worktree> [--copy <path>]... [--never <path>]...
                                  append /<path> for each --copy and !/<path> for each --never to <MAIN>/.worktreeinclude,
                                  then copy the listed ignored files into <worktree>. Every <path> has to be one of the
                                  worktree's unlisted files, and at least one is given
       include.sh share <default> --subject <subject>
                                  when <MAIN>/.worktreeinclude differs from origin/<default>, commit it alone on
                                  worktreeinclude/<stamp> in a new propose-<stamp> worktree, push it and open a pull
                                  request into <default>, or push it onto the open one
Prints one JSON object with "status" and exits 0. "stop" carries "reason" and "message".
Exit 1 means a usage error or an unexpected failure.
`;

const linked = (wt: string): boolean => {
  let entries;
  try {
    entries = worktreeList(wt);
  } catch {
    return false;
  }
  const real = realPath(wt);
  return entries.slice(1).some((e) => realPath(e.path) === real && !e.prunable);
};

type Pair = { readonly flag: string; readonly path: string };

const remember = (wt: string, pairs: readonly Pair[]): string => {
  if (!linked(wt)) {
    stop("unknown", `${wt} is no linked worktree of a clone`);
  }
  const { main, found } = survey(wt);
  const unlisted = new Set(found.unlisted);
  const missing = [...new Set(pairs.map((p) => p.path))]
    .filter((p) => !unlisted.has(p))
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (missing.length > 0) {
    stop("not-unlisted", `not unlisted in ${wt}: ${missing.join(", ")}`, { paths: missing });
  }
  const added = pairs.map((p) => pattern(p.path, p.flag === "--never"));
  const rules = join(main, LIST);
  const text = existsSync(rules) ? readFileSync(rules, "utf8") : "";
  const lead = text !== "" && !text.endsWith("\n") ? "\n" : "";
  appendFileSync(rules, lead + added.map((line) => `${line}\n`).join(""));
  return statusLine({ status: "ok", added, ...includeIgnored(wt) });
};

const succeeds = (where: string, args: readonly string[]): boolean =>
  run(["git", "-C", where, ...args]).code === 0;

const blobAt = (main: string, rev: string): string | null => {
  const r = run(["git", "-C", main, "rev-parse", "--verify", "-q", `${rev}:${LIST}`]);
  return r.code === 0 ? r.stdout.trim() : null;
};

const sharedPull = (main: string, base: string, state: "open" | "closed"): ListedPull | null => {
  const r = run(
    [
      "gh",
      "pr",
      "list",
      "--base",
      base,
      "--state",
      state,
      "--search",
      `head:${SHARE_PREFIX}/`,
      "--limit",
      "100",
      "--json",
      "number,url,state,headRefName,headRefOid",
    ],
    { cwd: main },
  );
  if (r.code !== 0) {
    stop("gh", `cannot list the ${state} pull requests into ${base}: ${r.stderr.trim()}`);
  }
  try {
    return newestShared(JSON.parse(r.stdout) as readonly ListedPull[]);
  } catch {
    throw new Failure(`gh pr list printed what is not JSON: ${r.stdout.trim()}`);
  }
};

const headBlob = (main: string, pr: ListedPull): string | null => {
  if (
    !succeeds(main, ["cat-file", "-e", `${pr.headRefOid}^{commit}`]) &&
    fetchFromOrigin(main, [`refs/pull/${pr.number}/head`]).code !== 0
  ) {
    stop("fetch-failed", `cannot fetch the head of pull request #${pr.number} from origin`);
  }
  return blobAt(main, pr.headRefOid);
};

type Shared = {
  readonly main: string;
  readonly base: string;
  readonly subject: string;
  readonly body: string;
  readonly changes: LineChanges;
};

const updated = (s: Shared, open: ListedPull): string => {
  const branch = open.headRefName;
  const pr = { number: open.number, url: open.url };
  const name = proposalName(SHARE_PREFIX, branch);
  const wt = name === null ? null : join(s.main, WORKTREES, name);
  if (
    name === null ||
    wt === null ||
    !listedNames(s.main, "propose-").includes(name) ||
    worktreeList(s.main).find((e) => realPath(e.path) === realPath(wt))?.branch !== branch
  ) {
    return stop(
      "no-worktree",
      `no propose-* worktree of this clone has ${branch} of pull request #${open.number} checked out`,
      { pr },
    );
  }
  git(wt, ["reset", "--quiet", "--hard", open.headRefOid]);
  copyFileSync(join(s.main, LIST), join(wt, LIST));
  git(wt, ["add", "--", LIST]);
  const staged = run(["git", "-C", wt, "diff", "--cached", "--quiet", "HEAD"]);
  if (staged.code === 1) {
    git(wt, ["commit", "--quiet", "-m", s.subject, "--", LIST]);
  } else if (staged.code !== 0) {
    throw new Failure(`git diff --cached failed: ${staged.stderr.trim()}`);
  }
  const push = run(["git", "-C", wt, "push", "--quiet", "origin", branch]);
  if (push.code !== 0) {
    stop("push-failed", push.stderr.trim(), { branch, worktree: wt });
  }
  const edit = run(["gh", "pr", "edit", String(open.number), "--body-file", s.body], {
    cwd: s.main,
  });
  if (edit.code !== 0) {
    stop("gh", `cannot rewrite the body of pull request #${open.number}: ${edit.stderr.trim()}`, {
      pr,
    });
  }
  return statusLine({
    status: "updated",
    branch,
    number: open.number,
    url: open.url,
    name,
    worktree: wt,
    ...s.changes,
  });
};

const opened = (s: Shared): string => {
  const { name, path: wt } = addWorktree(s.main, "propose", `refs/remotes/origin/${s.base}`);
  const kept = ensureIgnored(s.main, wt);
  if (kept.status === "stop") {
    removeWorktree(s.main, wt, false);
    return stop("still-not-ignored", kept.message, { notIgnored: kept.notIgnored });
  }
  copyFileSync(join(s.main, LIST), join(wt, LIST));
  const result = proposeIn(s.main, name, s.base, {
    prefix: SHARE_PREFIX,
    path: LIST,
    subject: s.subject,
    title: s.subject,
    body: s.body,
  });
  switch (result.kind) {
    case "opened":
      return statusLine({
        status: "opened",
        branch: result.branch,
        number: result.number,
        url: result.url,
        name,
        worktree: wt,
        ...s.changes,
      });
    case "exists":
      return stop("exists", result.message, {
        branch: result.branch,
        worktree: wt,
        pr: { number: result.number, url: result.url },
      });
    case "push-failed":
    case "create-failed":
      return stop(result.kind, result.message, { branch: result.branch, worktree: wt });
    case "unchanged":
      throw new Failure(`${LIST} in ${wt} equals origin/${s.base}, against the blobs read before`);
  }
};

const shareLocked = (main: string, base: string, subject: string): string => {
  if (fetchBranch(main, base).code !== 0) {
    stop("fetch-failed", `cannot fetch ${base} from origin`);
  }
  const ref = `refs/remotes/origin/${base}`;
  const path = join(main, LIST);
  const local = {
    ignored:
      !succeeds(main, ["ls-files", "--error-unmatch", "--", LIST]) &&
      succeeds(main, ["check-ignore", "-q", LIST]),
    main: existsSync(path) ? git(main, ["hash-object", "--", LIST]).trim() : null,
    base: blobAt(main, ref),
  };
  const early = localState(local);
  if (early !== null) {
    return statusLine({ status: "ok", ...early });
  }
  const open = sharedPull(main, base, "open");
  const closed = sharedPull(main, base, "closed");
  const state = shareState({
    ...local,
    open: open === null ? null : { number: open.number, url: open.url, blob: headBlob(main, open) },
    closed:
      closed === null
        ? null
        : {
            number: closed.number,
            url: closed.url,
            blob: headBlob(main, closed),
            merged: closed.state === "MERGED",
          },
  });
  if (state.state !== "differs") {
    return statusLine({ status: "ok", ...state });
  }
  const changes = lineChanges(
    readFileSync(path, "utf8"),
    local.base === null ? "" : git(main, ["show", `${ref}:${LIST}`]),
  );
  const dir = mkdtempSync(join(tmpdir(), "include-share-"));
  try {
    const body = join(dir, "body.md");
    writeFileSync(body, shareBody(changes));
    const shared = { main, base, subject, body, changes };
    return open === null ? opened(shared) : updated(shared, open);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const share = (base: string, subject: string): string => {
  if (run(["git", "check-ref-format", "--branch", base]).code !== 0) {
    throw new Failure(`not a valid branch name: ${base}`);
  }
  const main = located();
  const common = git(main, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim();
  const lock = join(common, "annetaan-worktreeinclude.lockdir");
  waitLock(lock);
  try {
    return shareLocked(main, base, subject);
  } finally {
    unlock(lock);
  }
};

const main = (args: readonly string[]): string => {
  const [sub, first, ...rest] = args;
  if (sub === "share" && first !== undefined && rest.length === 2 && rest[0] === "--subject") {
    return share(first, rest[1] ?? "");
  }
  if (sub !== "remember" || first === undefined || rest.length < 2 || rest.length % 2 !== 0) {
    throw new UsageError("");
  }
  const pairs: Pair[] = [];
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i] ?? "";
    if (flag !== "--copy" && flag !== "--never") {
      throw new UsageError("");
    }
    pairs.push({ flag, path: rest[i + 1] ?? "" });
  }
  return remember(first, pairs);
};

entry(import.meta.url, "include", USAGE, main);
