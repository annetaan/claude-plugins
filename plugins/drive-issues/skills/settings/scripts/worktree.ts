import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { hasBranch, mainWorktree, revParse, worktreeList } from "../../../scripts/clone.ts";
import { git, run } from "../../../scripts/command.ts";
import { fetchBranch, withCloneLock } from "../../../scripts/fetch.ts";
import { field, parseJson } from "../../../scripts/pure/json.ts";
import {
  branchOf,
  freeName,
  missingLine,
  newestProposal,
  stampOf,
  WORKTREES,
  type OpenPull,
} from "./pure/proposal.ts";
import { SETTINGS_PATH } from "../../../scripts/pure/drive-settings.ts";
import { splitLines } from "../../../scripts/pure/text.ts";
import { entry, Failure, statusLine, stop, UsageError } from "../../../scripts/status.ts";

const USAGE = `usage: worktree.sh start                 check the clone, gh and the repository, and print main and defaultBranch.
                                         Stops: not-a-repo, no-origin, gh, gh-auth, repo
       worktree.sh create <base>         fetch origin/<base> and add the detached worktree propose-<stamp> on its tip, and
                                         ${WORKTREES}/ to info/exclude when it lacks it. Stops: base-missing, fetch-failed
       worktree.sh proposal <base>       pr, the newest open pull request into <base> from a branch drive-settings/*, or null
       worktree.sh propose <name> <base> --subject <subject> --title <title> --body <file>
                                         in the worktree <name>, commit ${SETTINGS_PATH} alone on
                                         drive-settings/<stamp> with the repository's hooks, push it and open a pull request
                                         into <base>. Stops: unchanged, nothing committed; exists, a proposal is open and
                                         the commit is not pushed; push-failed; create-failed, pushed with no pull request
       worktree.sh remove <name> [--discard]
                                         remove the worktree <name> and its local branch. Stops with unpushed, and removes
                                         nothing, when it holds a change or a commit that is not on origin, unless
                                         --discard is given
Every subcommand prints one JSON object with "status" and exits 0. "stop" carries "reason" and "message".
Exit 1 means a usage error, a commit the repository's hooks refused, or an unexpected failure.
`;

const located = (): string => mainWorktree() ?? stop("not-a-repo", "not inside a git repository");

const start = (): string => {
  const main = located();
  if (run(["git", "-C", main, "remote", "get-url", "origin"]).code !== 0) {
    stop("no-origin", "the clone has no remote named origin");
  }
  if (run(["gh", "--version"]).code === 127) {
    stop("gh", "gh is not installed");
  }
  const auth = run(["gh", "auth", "status"]);
  if (auth.code !== 0) {
    stop("gh-auth", `gh is not logged in: ${splitLines(auth.stderr.trim()).at(-1) ?? ""}`);
  }
  const view = run(["gh", "repo", "view", "--json", "defaultBranchRef"], { cwd: main });
  if (view.code !== 0) {
    stop("repo", `cannot read the repository on GitHub: ${view.stderr.trim()}`);
  }
  const defaultBranch = field(field(parseJson(view.stdout), "defaultBranchRef"), "name");
  if (typeof defaultBranch !== "string" || defaultBranch === "") {
    stop("repo", "the repository on GitHub has no default branch");
  }
  return statusLine({ status: "ok", main, defaultBranch });
};

const excludeWorktrees = (main: string): void => {
  const path = git(main, [
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    "info/exclude",
  ]).trim();
  mkdirSync(dirname(path), { recursive: true });
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  appendFileSync(path, missingLine(text, `${WORKTREES}/`));
};

const takenIn = (main: string): readonly string[] => {
  const root = join(main, WORKTREES);
  return [
    ...(existsSync(root) ? readdirSync(root) : []),
    ...worktreeList(main).map(({ path }) => basename(path)),
  ];
};

const create = (base: string): string => {
  const main = located();
  const fetched = fetchBranch(main, base);
  if (fetched.code !== 0) {
    const asked = run([
      "git",
      "-C",
      main,
      "ls-remote",
      "--exit-code",
      "--heads",
      "origin",
      `refs/heads/${base}`,
    ]);
    return asked.code === 2
      ? stop("base-missing", `origin has no branch ${base}`)
      : stop("fetch-failed", `cannot fetch ${base} from origin: ${fetched.stderr.trim()}`);
  }
  return withCloneLock(main, () => {
    excludeWorktrees(main);
    const name = freeName(stampOf(new Date()), takenIn(main));
    const worktree = join(main, WORKTREES, name);
    git(main, ["worktree", "add", "--quiet", "--detach", worktree, `refs/remotes/origin/${base}`]);
    return statusLine({ status: "ready", worktree, name });
  });
};

const openPulls = (main: string, base: string): readonly OpenPull[] => {
  const listed = run(
    [
      "gh",
      "pr",
      "list",
      "--state",
      "open",
      "--base",
      base,
      "--limit",
      "1000",
      "--json",
      "number,url,headRefName",
    ],
    { cwd: main },
  );
  if (listed.code !== 0) {
    throw new Failure(`cannot list the open pull requests into ${base}: ${listed.stderr.trim()}`);
  }
  return JSON.parse(listed.stdout) as readonly OpenPull[];
};

const proposal = (base: string): string =>
  statusLine({ status: "ok", pr: newestProposal(openPulls(located(), base)) });

type Proposal = { readonly wt: string; readonly branch: string };

const proposalAt = (main: string, name: string): Proposal => {
  const wt = join(main, WORKTREES, name);
  const branch = branchOf(name);
  const isListed = (real: string): boolean =>
    worktreeList(main).some(({ path }) => existsSync(path) && realpathSync(path) === real);
  if (branch === null || !existsSync(wt) || !isListed(realpathSync(wt))) {
    throw new Failure(`${name} is no propose-* worktree of this clone`);
  }
  return { wt, branch };
};

type Texts = { readonly subject: string; readonly title: string; readonly body: string };

const textsOf = (rest: readonly string[]): Texts => {
  const [subjectFlag, subject, titleFlag, title, bodyFlag, body, ...more] = rest;
  if (
    subjectFlag !== "--subject" ||
    subject === undefined ||
    titleFlag !== "--title" ||
    title === undefined ||
    bodyFlag !== "--body" ||
    body === undefined ||
    more.length > 0
  ) {
    throw new UsageError("");
  }
  return { subject, title, body };
};

const isUnchanged = (wt: string): boolean => {
  const compared = run([
    "git",
    "-C",
    wt,
    "diff",
    "--cached",
    "--quiet",
    "HEAD",
    "--",
    SETTINGS_PATH,
  ]);
  if (compared.code > 1) {
    throw new Failure(`git diff --cached failed: ${compared.stderr.trim()}`);
  }
  return compared.code === 0;
};

const propose = (name: string, base: string, { subject, title, body }: Texts): string => {
  const main = located();
  const { wt, branch } = proposalAt(main, name);
  git(wt, ["add", "--force", "--", SETTINGS_PATH]);
  if (isUnchanged(wt)) {
    return stop("unchanged", `${SETTINGS_PATH} is the same as on origin/${base}`);
  }
  git(wt, ["checkout", "--quiet", "-b", branch]);
  git(wt, ["commit", "--quiet", "-m", subject, "--", SETTINGS_PATH]);
  const open = newestProposal(openPulls(main, base));
  if (open !== null) {
    return stop("exists", `pull request #${open.number} from a drive-settings/* branch is open`, {
      branch,
      ...open,
    });
  }
  const push = run(["git", "-C", wt, "push", "--quiet", "origin", branch]);
  if (push.code !== 0) {
    return stop("push-failed", push.stderr.trim(), { branch });
  }
  const created = run(
    ["gh", "pr", "create", "--base", base, "--head", branch, "--title", title, "--body-file", body],
    { cwd: wt },
  );
  if (created.code !== 0) {
    return stop("create-failed", created.stderr.trim(), { branch });
  }
  const url = splitLines(created.stdout.trim()).at(-1) ?? "";
  const number = /\/pull\/(\d+)$/u.exec(url)?.[1];
  if (number === undefined) {
    throw new Failure(`gh pr create printed no pull request URL: ${created.stdout.trim()}`);
  }
  return statusLine({ status: "opened", branch, number: Number(number), url });
};

const changesIn = (wt: string): readonly string[] => [
  ...new Set(
    [
      ["status", "--porcelain", "--untracked-files=all"],
      ["status", "--porcelain", "--untracked-files=all", "--ignored", "--", SETTINGS_PATH],
    ].flatMap((args) => splitLines(git(wt, args))),
  ),
];

const isOnOrigin = (wt: string, branch: string, tips: readonly string[]): boolean => {
  const count = git(wt, ["rev-list", "--count", ...tips, "--not", "--remotes=origin"]).trim();
  if (count === "0") {
    return true;
  }
  const pushed = run(["git", "-C", wt, "ls-remote", "origin", `refs/heads/${branch}`]);
  return tips.every((tip) => pushed.stdout.startsWith(`${tip}\t`));
};

const remove = (name: string, discard: boolean): string => {
  const main = located();
  const { wt, branch } = proposalAt(main, name);
  const branched = hasBranch(main, branch);
  if (!discard) {
    const changes = changesIn(wt);
    if (changes.length > 0) {
      stop("unpushed", `${wt} holds changes that are not committed: ${changes.join(", ")}`);
    }
    const tips = [
      revParse(wt, "HEAD"),
      ...(branched ? [revParse(main, `refs/heads/${branch}`)] : []),
    ];
    if (!isOnOrigin(wt, branch, tips)) {
      stop("unpushed", `${wt} holds a commit that is not on origin`);
    }
  }
  git(main, ["worktree", "remove", "--force", wt]);
  if (branched) {
    git(main, ["branch", "--quiet", "-D", branch]);
  }
  return statusLine({ status: "removed" });
};

const main = (args: readonly string[]): string => {
  const [sub, first, second, ...rest] = args;
  if (sub === "start" && args.length === 1) {
    return start();
  }
  if (sub === "create" && first !== undefined && args.length === 2) {
    return create(first);
  }
  if (sub === "proposal" && first !== undefined && args.length === 2) {
    return proposal(first);
  }
  if (sub === "propose" && first !== undefined && second !== undefined) {
    return propose(first, second, textsOf(rest));
  }
  if (sub === "remove" && first !== undefined && args.length === 2) {
    return remove(first, false);
  }
  if (sub === "remove" && first !== undefined && second === "--discard" && args.length === 3) {
    return remove(first, true);
  }
  throw new UsageError("");
};

entry(import.meta.url, "worktree", USAGE, main);
