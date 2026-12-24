import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { worktreeList } from "./clone.ts";
import { run } from "./command.ts";
import { fetchBranch } from "./fetch.ts";
import { skillFile } from "./installed-skills.ts";
import { currentSignatures, IMPOSSIBLE_FILE, parseImpossibleFile } from "./pure/impossible.ts";
import { squeeze } from "./pure/text.ts";
import { entry, Failure, statusLine, stop, UsageError } from "./status.ts";
import { historyGroups, runIssues, type MergedPr } from "./pure/run-history.ts";
import { isDate, parseSettings, SETTINGS_PATH, type Settings } from "./pure/settings-file.ts";
import { showFields, type SettingsFields, type SettingsRead } from "./pure/settings-show.ts";
import { DESIGN_COMMENT } from "./pure/comment-markers.ts";
import { detectPrSignals, parseUnifiedZeroDiff, type PrSignalInput } from "./pure/reverts.ts";

const USAGE = `usage: settings.sh show <dir> [<level>]             the settings of the clone at <dir>, read from .claude/annetaan-settings.md on
                                                    origin's default branch, the line to print, and the model, effort and
                                                    fallback it gives each levelled agent and each review seat, and
                                                    runners, agy or claude per role (workflow-design,
                                                    workflow-design-reviewer, issue-planner), read from the
                                                    runners: block of the same file: a role the block leaves out, or
                                                    every role when the file is missing or ignored, gets its default,
                                                    claude for workflow-design and agy for the others, and
                                                    driveRuns, {"runs","problem","lines"} of the line drive-runs: runs is
                                                    its whole number from 1, null with no line, and problem says
                                                    what is wrong with a line that cannot be read, with runs null,
                                                    and changes no other field, and lines is every drive-runs
                                                    line of the front matter, with the indented lines under it,
                                                    verbatim and in file order, a bad one too, [] with none, and
                                                    skills, the list skills: of the file: {"entries","lines"}, one
                                                    {"label","skill","for","default"} per entry, or, when the
                                                    list cannot be used, {"problems","lines"}, one line per
                                                    problem, which changes no other field, and lines as in
                                                    driveRuns, both [] with no skills: key, and
                                                    kept, the front matter lines of the keys /annetaan:settings does
                                                    not set, such as exclude-labels and merge-resolver, verbatim and in
                                                    file order, [] when there is no file or no front matter. <level>,
                                                    standard or high, overrides the level only
       settings.sh history <dir> [--since <YYYY-MM-DD>]
                                                    the pull requests merged after <YYYY-MM-DD>, or after the settings file's
                                                    evaluated date without --since: their Level: lines grouped by level
                                                    and source, and in designRunners by the runner of the design
                                                    session (agy, claude, none) with the revert and 14-day fix rates
                                                    and the design review counts; per run, the issue its Closes #<n>
                                                    line names and designReview, the taken and rejected answers of
                                                    that issue's design comment and the rejected ones a fix pull
                                                    request changed a path of within 14 days (missed); the time per phase from their Phase: lines, the revert
                                                    rate, and the rate of fix pull requests that change the same lines within
                                                    14 days, each with a sample-size note at ten or fewer, and
                                                    impossible: {path, entries, signatures}, the entries of
                                                    IMPOSSIBLE.md in the main worktree, [] when it is missing,
                                                    and the Model: each level gives under agy and claude
       settings.sh skill <dir> <skill>              path, the absolute path of the SKILL.md of <skill>, <plugin>:<skill> of
                                                    an enabled plugin, or <skill> of the main worktree of the clone
                                                    at <dir> or else of the user, null when it is not installed
Every subcommand prints one JSON object with "status" and exits 0.
Exit 1 means a usage error, <dir> is not inside a git clone, or the installed plugins cannot be read.
`;

const oneLine = (text: string, fallback: string): string => squeeze(text) || fallback;

const DEFAULT_HEAD = /^ref: refs\/heads\/(\S+)\tHEAD$/mu;

export const settingsAt = (top: string, ref: string): Settings => {
  const shown = run(["git", "-C", top, "show", `${ref}:${SETTINGS_PATH}`]);
  return parseSettings(shown.code === 0 ? shown.stdout : null);
};

const readFile = (where: string): SettingsRead => {
  const listed = run(["git", "-C", where, "ls-remote", "--symref", "origin", "HEAD"]);
  if (listed.code !== 0) {
    return { problem: oneLine(listed.stderr, "git ls-remote failed") };
  }
  const branch = DEFAULT_HEAD.exec(listed.stdout)?.[1];
  if (branch === undefined) {
    return { problem: "origin names no default branch" };
  }
  const fetched = fetchBranch(where, branch);
  if (fetched.code !== 0) {
    return { problem: oneLine(fetched.stderr, "git fetch failed") };
  }
  const ref = `origin/${branch}`;
  return { problem: null, ref, settings: settingsAt(where, ref) };
};

const cloneDir = (where: string): string => {
  if (run(["git", "-C", where, "rev-parse", "--git-dir"]).code !== 0) {
    throw new Failure(`not inside a git clone: ${where}`);
  }
  return where;
};

const today = (): string => {
  const now = new Date();
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
};

export const settingsOf = (dir: string, override: string | null): SettingsFields =>
  showFields(readFile(cloneDir(dir)), override, today());

const show = (dir: string, override: string | null): string =>
  statusLine({ status: "ok", ...settingsOf(dir, override) });

const evaluatedDate = (where: string): string | null => {
  const read = readFile(where);
  return read.problem === null && read.settings.run.kind === "valid"
    ? read.settings.run.evaluated
    : null;
};

const ghList = <T>(where: string, cmd: readonly string[], what: string): T => {
  const listed = run(cmd, { cwd: where });
  if (listed.code !== 0) {
    stop("gh", oneLine(listed.stderr, `${what} failed`));
  }
  try {
    return JSON.parse(listed.stdout) as T;
  } catch {
    return stop("gh", `${what} printed no JSON: ${oneLine(listed.stdout, "empty output")}`);
  }
};

const designComment = (where: string, issue: number): string | null => {
  const listed = run(
    [
      "gh",
      "api",
      `repos/{owner}/{repo}/issues/${issue}/comments`,
      "--paginate",
      "--jq",
      `.[] | select(.body | startswith("${DESIGN_COMMENT}")) | {body}`,
    ],
    { cwd: where },
  );
  if (listed.code !== 0) {
    stop("gh", oneLine(listed.stderr, `gh api comments of #${issue} failed`));
  }
  const first = listed.stdout.split("\n").find((line) => line.trim() !== "");
  if (first === undefined) {
    return null;
  }
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(first);
  } catch {
    parsed = null;
  }
  const body: unknown =
    typeof parsed === "object" && parsed !== null && "body" in parsed ? parsed.body : null;
  if (typeof body !== "string") {
    return stop(
      "gh",
      `gh api comments of #${issue} printed no comment body: ${oneLine(first, "")}`,
    );
  }
  return body;
};

const DIFF_MARK = "---ANNETAAN-DIFF---";

const signalInput = (where: string, pr: MergedPr): PrSignalInput => {
  const oid = pr.mergeCommit?.oid ?? null;
  const base = {
    number: pr.number,
    title: pr.title,
    body: pr.body,
    mergedAt: pr.mergedAt,
    mergeCommitOid: oid,
    headRefName: pr.headRefName,
    labels: pr.labels.map((label) => label.name),
  };
  const known =
    oid !== null && run(["git", "-C", where, "cat-file", "-e", `${oid}^{commit}`]).code === 0;
  const shown = known
    ? run([
        "git",
        "-C",
        where,
        "show",
        `--format=%B%n${DIFF_MARK}`,
        "--unified=0",
        "--first-parent",
        oid,
      ])
    : null;
  if (shown === null || shown.code !== 0) {
    return { ...base, mergeCommitMessage: null, diff: null };
  }
  const at = shown.stdout.indexOf(`\n${DIFF_MARK}\n`);
  const message = at === -1 ? shown.stdout : shown.stdout.slice(0, at);
  const diff = at === -1 ? "" : shown.stdout.slice(at + DIFF_MARK.length + 2);
  return { ...base, mergeCommitMessage: message, diff: parseUnifiedZeroDiff(diff) };
};

const history = (dir: string, sinceArg: string | null): string => {
  const where = cloneDir(dir);
  const since = sinceArg ?? evaluatedDate(where);
  const prs = ghList<readonly MergedPr[]>(
    where,
    [
      "gh",
      "pr",
      "list",
      "--state",
      "merged",
      "--limit",
      "1000",
      "--json",
      "number,url,title,body,mergedAt,mergeCommit,headRefName,labels",
      ...(since === null ? [] : ["--search", `merged:>${since}`]),
    ],
    "gh pr list",
  );
  const signals = detectPrSignals(prs.map((pr) => signalInput(where, pr)));
  const designComments = new Map(
    runIssues(prs).flatMap((issue) => {
      const body = designComment(where, issue);
      return body === null ? [] : [[issue, body] as const];
    }),
  );
  const path = join(worktreeList(where)[0]?.path ?? where, IMPOSSIBLE_FILE);
  return statusLine({
    status: "ok",
    since,
    prs: prs.length,
    ...historyGroups(prs, signals, designComments),
    impossible: {
      path,
      entries: existsSync(path) ? parseImpossibleFile(readFileSync(path, "utf8")) : [],
      signatures: currentSignatures(),
    },
  });
};

const skill = (dir: string, name: string): string => {
  const where = cloneDir(dir);
  const path = skillFile(worktreeList(where)[0]?.path ?? where, name);
  return statusLine({ status: "ok", path });
};

const main = (args: readonly string[]): string => {
  const [sub, dir, third, ...rest] = args;
  if (sub === "show" && dir !== undefined && rest.length === 0) {
    if (third === undefined || third === "standard" || third === "high") {
      return show(dir, third ?? null);
    }
  }
  if (sub === "skill" && dir !== undefined && third !== undefined && rest.length === 0) {
    return skill(dir, third);
  }
  if (sub === "history" && dir !== undefined && third === undefined) {
    return history(dir, null);
  }
  const [date, ...extra] = rest;
  if (
    sub === "history" &&
    dir !== undefined &&
    third === "--since" &&
    date !== undefined &&
    isDate(date) &&
    extra.length === 0
  ) {
    return history(dir, date);
  }
  throw new UsageError("");
};

entry(import.meta.url, "settings", USAGE, main);
