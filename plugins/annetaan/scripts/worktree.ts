import { join } from "node:path";
import { isAncestor, onOrigin } from "./branches.ts";
import { revParse, worktreeList } from "./clone.ts";
import { ensureIgnored } from "./exclude.ts";
import { git, run } from "./command.ts";
import { fetchBranch } from "./fetch.ts";
import { requiredGh } from "./pure/gh-version.ts";
import { splitLines } from "./pure/text.ts";
import { entry, Failure, statusLine, stop, UsageError } from "./status.ts";
import { includeIgnored } from "./include-copy.ts";
import { newestProposal } from "./pure/proposal.ts";
import { openPulls, proposeIn } from "./proposals.ts";
import {
  addWorktree,
  listedNames,
  located,
  mergeIn,
  removeWorktree,
  WORKTREES,
} from "./worktrees.ts";

const USAGE = `usage: worktree.sh start [--issues]               check the clone, gh and the repository, and with --issues that the
                                                  repository has Issues turned on
       worktree.sh create <base> --kind run|propose
                                                  fetch origin/<base> and add a detached worktree run-<stamp> or propose-<stamp> on its tip,
                                                  add .claude/worktrees/ and work-reports/ to info/exclude when it lacks them,
                                                  copy into it the ignored files <MAIN>/.worktreeinclude lists, and print
                                                  ignored, copied, notIgnored and the unlisted ignored files
       worktree.sh sync <name> <base>             whether HEAD of the run-* worktree <name> conflicts with origin/<base>; on a conflict, start the merge,
                                                  and print merged when the merge-resolver of .claude/annetaan-settings.md settles every conflict
       worktree.sh pr [<number>]                  the open pull request <number>, or the open pull requests of the user that conflict
       worktree.sh proposal <prefix> <base>       the newest open pull request into <base> from a branch <prefix>/*, or null
       worktree.sh propose <name> <base> --prefix <prefix> --path <path> --subject <subject> --title <title> --body <file>
                                                  in the propose-* worktree <name>, commit <path> alone on <prefix>/<stamp>,
                                                  push it and open a pull request into <base>
Every subcommand prints one JSON object with "status" and exits 0. "stop" carries "reason" and "message".
Exit 1 means a usage error or an unexpected failure.
`;

type Kind = "run" | "propose";

const resolveName = (main: string, name: string, kind: Kind): string => {
  if (
    !new RegExp(`^${kind}-[A-Za-z0-9._-]+$`, "u").test(name) ||
    !listedNames(main, `${kind}-`).includes(name)
  ) {
    stop("unknown", `${name} is no ${kind}-* worktree of this clone`);
  }
  return join(main, WORKTREES, name);
};

const start = (needsIssues: boolean): string => {
  const main = located();
  if (run(["git", "-C", main, "remote", "get-url", "origin"]).code !== 0) {
    stop("no-origin", "the clone has no remote named origin", { main });
  }
  const ghRun = run(["gh", "--version"]);
  if (ghRun.code === 127) {
    stop("gh", "gh is not installed", { main });
  }
  const gh = requiredGh(ghRun.stdout);
  if (gh.kind === "old") {
    return stop("gh", gh.message, { main });
  }
  const out = { main, gh: gh.version };
  const auth = run(["gh", "auth", "status"]);
  if (auth.code !== 0) {
    stop("gh-auth", `gh is not logged in: ${splitLines(auth.stderr.trim()).at(-1) ?? ""}`, out);
  }
  const view = run(
    ["gh", "repo", "view", "--json", "nameWithOwner,hasIssuesEnabled,defaultBranchRef"],
    {
      cwd: main,
    },
  );
  if (view.code !== 0) {
    stop("repo", `cannot read the repository on GitHub: ${view.stderr.trim()}`, out);
  }
  const repo = JSON.parse(view.stdout) as {
    readonly nameWithOwner: string;
    readonly hasIssuesEnabled: boolean;
    readonly defaultBranchRef?: { readonly name?: string } | null;
  };
  if (needsIssues && !repo.hasIssuesEnabled) {
    stop("issues-off", `issues are turned off in ${repo.nameWithOwner}`, out);
  }
  return statusLine({
    status: "ok",
    main,
    mainBranch: worktreeList(main)[0]?.branch ?? null,
    defaultBranch: repo.defaultBranchRef?.name ?? null,
    gh: out.gh,
  });
};

const create = (base: string, kind: Kind): string => {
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
    status: "ready",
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

const prInfo = (main: string, number: number): Readonly<Record<string, unknown>> => {
  const r = run(
    [
      "gh",
      "pr",
      "view",
      String(number),
      "--json",
      "number,state,url,title,headRefName,baseRefName,isCrossRepository",
    ],
    { cwd: main },
  );
  if (r.code !== 0) {
    stop("unknown", `cannot read pull request #${number}: ${r.stderr.trim()}`);
  }
  const p = JSON.parse(r.stdout) as {
    readonly number: number;
    readonly state: string;
    readonly url: string;
    readonly title: string;
    readonly headRefName: string;
    readonly baseRefName: string;
    readonly isCrossRepository: boolean;
  };
  const info = {
    number: p.number,
    url: p.url,
    title: p.title,
    head: p.headRefName,
    base: p.baseRefName,
  };
  if (p.state !== "OPEN") {
    stop("not-open", `pull request #${p.number} is ${p.state.toLowerCase()}`, { pr: info });
  }
  if (p.isCrossRepository) {
    stop(
      "fork",
      `pull request #${p.number} comes from a fork, and its branch cannot be pushed from here`,
      { pr: info },
    );
  }
  return info;
};

const pr = (number: string | undefined): string => {
  const main = located();
  if (number !== undefined) {
    if (!/^\d+$/.test(number)) {
      throw new Failure(`not a pull request number: ${number}`);
    }
    return statusLine({ status: "ok", pr: prInfo(main, Number(number)) });
  }
  const r = run(
    [
      "gh",
      "pr",
      "list",
      "--author",
      "@me",
      "--state",
      "open",
      "--limit",
      "100",
      "--json",
      "number,title,url,headRefName,baseRefName,mergeable",
    ],
    { cwd: main },
  );
  if (r.code !== 0) {
    stop("gh", `cannot list the open pull requests: ${r.stderr.trim()}`);
  }
  const listedPrs = JSON.parse(r.stdout) as readonly {
    readonly number: number;
    readonly title: string;
    readonly url: string;
    readonly headRefName: string;
    readonly baseRefName: string;
    readonly mergeable: string;
  }[];
  const candidates = listedPrs
    .filter((p) => p.mergeable === "CONFLICTING")
    .map((p) => ({
      number: p.number,
      title: p.title,
      url: p.url,
      head: p.headRefName,
      base: p.baseRefName,
    }))
    .toSorted((a, b) => a.number - b.number);
  return statusLine({ status: "pick", candidates });
};

const proposal = (prefix: string, base: string): string =>
  statusLine({ status: "ok", pr: newestProposal(prefix, openPulls(located(), base)) });

const PROPOSE_FLAGS = ["--prefix", "--path", "--subject", "--title", "--body"] as const;

type ProposeFlags = { readonly [K in (typeof PROPOSE_FLAGS)[number]]: string };

const proposeFlags = (rest: readonly string[]): ProposeFlags => {
  const flags = new Map<string, string>();
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i] ?? "";
    const value = rest[i + 1];
    if (
      value === undefined ||
      !(PROPOSE_FLAGS as readonly string[]).includes(flag) ||
      flags.has(flag)
    ) {
      throw new UsageError("");
    }
    flags.set(flag, value);
  }
  const value = (flag: (typeof PROPOSE_FLAGS)[number]): string => {
    const v = flags.get(flag);
    if (v === undefined) {
      throw new UsageError(`missing ${flag}`);
    }
    return v;
  };
  return {
    "--prefix": value("--prefix"),
    "--path": value("--path"),
    "--subject": value("--subject"),
    "--title": value("--title"),
    "--body": value("--body"),
  };
};

const propose = (name: string, base: string, flags: ProposeFlags): string => {
  const result = proposeIn(located(), name, base, {
    prefix: flags["--prefix"],
    path: flags["--path"],
    subject: flags["--subject"],
    title: flags["--title"],
    body: flags["--body"],
  });
  switch (result.kind) {
    case "opened":
      return statusLine({
        status: "opened",
        branch: result.branch,
        number: result.number,
        url: result.url,
      });
    case "unchanged":
      return stop("unchanged", result.message);
    case "exists":
      return stop("exists", result.message, {
        number: result.number,
        url: result.url,
        branch: result.branch,
      });
    case "push-failed":
    case "create-failed":
      return stop(result.kind, result.message, { branch: result.branch });
  }
};

const main = (args: readonly string[]): string => {
  const [sub, first, second, third] = args;
  const count = args.length;
  if (sub === "start" && (count === 1 || (count === 2 && first === "--issues"))) {
    return start(first === "--issues");
  }
  if (
    sub === "create" &&
    count === 4 &&
    first !== undefined &&
    second === "--kind" &&
    (third === "run" || third === "propose")
  ) {
    return create(first, third);
  }
  if (sub === "sync" && count === 3 && first !== undefined && second !== undefined) {
    return sync(first, second);
  }
  if (sub === "pr" && count <= 2) {
    return pr(first);
  }
  if (sub === "proposal" && count === 3 && first !== undefined && second !== undefined) {
    return proposal(first, second);
  }
  if (sub === "propose" && first !== undefined && second !== undefined) {
    return propose(first, second, proposeFlags(args.slice(3)));
  }
  throw new UsageError("");
};

entry(import.meta.url, "worktree", USAGE, main);
