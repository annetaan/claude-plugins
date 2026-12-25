import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { worktreeList } from "./clone.ts";
import { run } from "./command.ts";
import { fetchBranch } from "./fetch.ts";
import { LEVELS, type Level } from "./pure/agent-table.ts";
import { currentSignatures, IMPOSSIBLE_FILE, parseImpossibleFile } from "./pure/impossible.ts";
import { squeeze } from "./pure/text.ts";
import { start } from "./command-line.ts";
import { command, matching, oneOf, optional, required, text, type Form } from "./pure/arguments.ts";
import { Failure, statusLine, stop, type Output } from "./status.ts";
import { historyGroups, runIssues, type MergedPr } from "./pure/run-history.ts";
import { isDate, parseSettings, SETTINGS_PATH, type Settings } from "./pure/settings-file.ts";
import { showFields, type SettingsFields, type SettingsRead } from "./pure/settings-show.ts";
import { DESIGN_COMMENT } from "./pure/comment-markers.ts";
import { detectPrSignals, parseUnifiedZeroDiff, type PrSignalInput } from "./pure/reverts.ts";

const oneLine = (output: string, fallback: string): string => squeeze(output) || fallback;

const DEFAULT_HEAD = /^ref: refs\/heads\/(\S+)\tHEAD$/mu;

const settingsAt = (top: string, ref: string): Settings => {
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

export const settingsOf = (dir: string, override: Level | null): SettingsFields =>
  showFields(readFile(cloneDir(dir)), override, today());

const show = (dir: string, override: Level | null): string =>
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

const FORM: Form<Output> = {
  script: "settings",
  lead: `Every subcommand prints one JSON object with "status" and exits 0.
Exit 1 means a usage error, or <dir> is not inside a git clone.`,
  commands: {
    show: command({
      about: `The settings of the clone at <dir>, read from .claude/annetaan-settings.md on origin's default branch, the line to
print, and the model, effort and fallback it gives each levelled agent and each review seat, and runners, agy or
claude per role (workflow-design, workflow-design-reviewer, issue-planner), read from the runners: block of the
same file: a role the block leaves out, or every role when the file is missing or ignored, gets its default, claude
for workflow-design and agy for the others, and kept, the front matter lines of the keys /annetaan:settings does
not set, such as merge-resolver, verbatim and in file order, [] when there is no file or no front matter. A level given here overrides the level only.`,
      takes: { dir: required(text("dir")), level: optional(oneOf(LEVELS)) },
      flags: {},
      run: ({ dir, level }) => show(dir, level),
    }),
    history: command({
      about: `What the pull requests merged after <YYYY-MM-DD>, or after the settings file's evaluated date without --since,
say of their runs, in the Level: and Phase: lines of their bodies.
{"status":"ok","since","prs","runs":[...],"groups":[...],"designRunners":[...],"reverts":{...},"phases":[...],
"unread":[...],"impossible":{...}}
since       the date it starts after, null when there is none
prs         how many pull requests it read, with or without a Level: line
runs        one per pull request with a Level: line, oldest merge first:
            pr, url, mergedAt; level, source (file, default or override), designRunner (agy, claude or none),
            tasks, rounds, findings, as its Level: line has them
            reverted: a later pull request reverted it
            fixWithin14d: a later fix pull request, by its label, branch or title, changed the same lines within
            14 days of its merge
            phases: phase, start and end of each Phase: line
            issue: the number its Closes #<n> line names, or null
            designReview: how the design answered its review, from the ## Design review section of the design
            comment on that issue, null without one: taken and rejected, the number of findings answered so;
            missed, the rejected ones a fix pull request later proved right, by changing a path the finding names
            within 14 days of the merge, each as finding (the <k> of its DR<k>) and fixedBy (that pull request);
            unread, the lines of the section that are no answer
groups      one per level and source: runs, and the sums tasks, rounds and findings; sendBacks, rounds less tasks;
            sendBacksPerRun, findingsPerRun; reverted and fixWithin14d, how many of its runs are so, with
            revertRate and fixRate, each per run; sampleNote
designRunners
            one per designRunner that has runs: runs, reverted, revertRate, fixWithin14d, fixRate; reviewed, its
            runs with a designReview; taken, rejected and missed, the sums over those; sampleNote
reverts     prs, reverted, revertRate, fixWithin14d, fixRate, over every pull request read, with or without a
            Level: line, the rates per pull request; sampleNote
phases      one per phase (design, implement, review, merge, finish) that a pull request has a Phase: line of: runs,
            the pull requests with one; entries, their lines; totalSeconds, the sum; medianSeconds and
            meanSeconds, per run; sampleNote
unread      pr and line of each Level: line that no level reads; it counts as no run
sampleNote  a sentence when ten or fewer runs, or pull requests in reverts, stand behind the numbers beside it,
            null above ten
impossible  the runs that stopped with no pull request. path: IMPOSSIBLE.md in the main worktree, which git
            ignores. entries: one per run, [] when the file is missing: date, request, level, source, runner (of
            its design session), model (the models it ran on), reason, check, missing, report.
            signatures.<level>.<runner>: the model a run would carry now at that level, with workflow-design on
            that runner, agy or claude. An entry whose model differs from it ran on other models than the pair
            gives, and may go through now
Stops: {"status":"stop","reason","message"} with reason gh, when a gh call fails or prints no JSON.`,
      takes: { dir: required(text("dir")) },
      flags: {
        "--since": optional(
          matching("<YYYY-MM-DD>", (word) => (isDate(word) ? word : null), "a date"),
        ),
      },
      run: (given) => history(given.dir, given["--since"]),
    }),
  },
  tail: "",
};

start(import.meta.url, FORM);
