import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { askClaude } from "../../../scripts/ask-claude.ts";
import { pause } from "../../../scripts/clock.ts";
import { environment, git, run, saidBy } from "../../../scripts/command.ts";
import { originDefault, runOk } from "../../../scripts/open-issues.ts";
import { macSleep, type MacSleep } from "../../../scripts/pmset.ts";
import { requiredGh } from "../../../scripts/pure/gh-version.ts";
import { entry, Failure, statusLine, stop, UsageError } from "../../../scripts/status.ts";
import { drawPage, measurePage } from "./chrome.ts";
import {
  altOf,
  ANSWER_SCHEMA,
  answerOf,
  asCommitted,
  commentOf,
  IMAGE,
  materialText,
  nextOf,
  PAGE,
  pullRequestOf,
  selectionOf,
  sourceIssuesOf,
  takenOf,
  type Answer,
  type ClosedIssue,
  type DecisionIssue,
  type Material,
  type Selection,
} from "./pure/explanation.ts";
import {
  DECISION_FILE,
  MATERIAL,
  promptFor,
  PULL_REQUEST_FILE,
  REPOSITORY,
  sourceIssueFile,
  type Materials,
} from "./pure/instructions.ts";

const USAGE = `usage: explain.sh check [<selection>]   what is missing, how many issues the selection takes, and how this Mac sleeps
       explain.sh run [<selection>]     explain the open decision issues the selection takes

<selection> is one of, each word one argument:
  all                     every open issue labelled decision without an explanation, oldest first; also with none
  #<n>                    issue <n>, open and labelled decision, even when it has an explanation
  limit=<n> [old|latest]  the oldest (old, the default) or newest <n> of those without an explanation
<n> is a whole number from 1, with no leading zero. Any other words are a usage error.

Each prints one JSON object and exits 0. Exit 1 is a usage error or an unexpected failure, with
"explain: <message>" on stderr.

check   {"status":"ready"|"none","left","sleep","power":"ac"|"battery"}. left: the issues the selection takes,
        none when 0. sleep: the minutes under AC Power in pmset -g custom, 0 for never.
run     {"status":"done","explained":[{"number","title","url","verdict":"close"|"look","line"}],
        "failed":[{"number","title","url","message"}]}, once the selection takes no more. It prints one line per
        step on stderr. It explains one issue after another with no wait, and waits 10 minutes when the issues
        cannot be read. A failed issue is not tried again in the same run, and counts toward limit=<n>.
Stops: {"status":"stop","reason","message"} with reason
  macos    pmset is missing, or shows no sleep value under AC Power or no power source
  gh       gh is missing or too old
  gh-auth  gh is not logged in
  repo     this directory belongs to no repository on GitHub
  chrome   Google Chrome is not installed
  issue    #<n> is not an open issue labelled decision
  sleep    run only: issues are left and this Mac sleeps on AC power
`;

const MINUTE_MS = 60_000;
const RETRY_MINUTES = 10;
const EXPLAIN_MINUTES = 10;

const MATERIAL_FIELDS = "number,title,url,state,body";

const CHROME =
  process.env["EXPLAIN_CHROME"] ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

type Machine = MacSleep & { readonly nameWithOwner: string };

const inTemporary = <T>(work: (dir: string) => T): T => {
  const dir = mkdtempSync(join(tmpdir(), "explain-decision-"));
  try {
    return work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
};

const machine = (): Machine => {
  const mac = macSleep();
  if (mac === null) {
    return stop(
      "macos",
      "pmset shows no sleep value under AC Power or no power source: this skill runs on macOS only",
    );
  }
  const gh = requiredGh(run(["gh", "--version"]).stdout);
  if (gh.kind === "old") {
    return stop("gh", gh.message);
  }
  const auth = run(["gh", "auth", "status"]);
  if (auth.code !== 0) {
    return stop("gh-auth", (auth.stderr.trim() || auth.stdout.trim()).split("\n")[0] ?? "");
  }
  const repository = run(["gh", "repo", "view", "--json", "nameWithOwner"]);
  if (repository.code !== 0) {
    return stop("repo", repository.stderr.trim());
  }
  if (!existsSync(CHROME)) {
    return stop("chrome", `Google Chrome is not at ${CHROME}`);
  }
  const { nameWithOwner } = JSON.parse(repository.stdout) as {
    readonly nameWithOwner: string;
  };
  return { ...mac, nameWithOwner };
};

const decisionIssues = (): readonly DecisionIssue[] =>
  JSON.parse(
    runOk([
      "gh",
      "issue",
      "list",
      "--label",
      "decision",
      "--state",
      "open",
      "--limit",
      "1000",
      "--json",
      `${MATERIAL_FIELDS},comments`,
    ]),
  ) as readonly DecisionIssue[];

const orFailure = <T>(work: () => T): T | Failure => {
  try {
    return work();
  } catch (error) {
    if (error instanceof Failure) {
      return error;
    }
    throw error;
  }
};

const say = (text: string): void => {
  process.stderr.write(`${text}\n`);
};

const waitMinutes = (why: string, minutes: number): void => {
  const untilMs = Date.now() + minutes * MINUTE_MS;
  say(`${why}: waiting until ${new Date(untilMs).toLocaleString()}`);
  for (let now = Date.now(); now < untilMs; now = Date.now()) {
    pause(Math.min(MINUTE_MS, untilMs - now));
  }
};

const writeRepository = (dir: string): void => {
  const top = git(".", ["rev-parse", "--show-toplevel"]).trim();
  const { sha } = originDefault(top);
  const noAttributes = git(top, ["hash-object", "-t", "tree", "--stdin"]).trim();
  const settings = git(top, ["config", "--null", "--name-only", "--list"]).split("\0");
  inTemporary((holder) => {
    const env = environment({
      GIT_INDEX_FILE: join(holder, "index"),
      GIT_ATTR_SOURCE: noAttributes,
    });
    git(top, ["read-tree", sha], { env });
    git(
      top,
      [
        ...asCommitted(settings).flatMap((setting) => ["-c", setting]),
        "checkout-index",
        "--all",
        "--force",
        `--prefix=${join(dir, REPOSITORY)}/`,
      ],
      { env },
    );
  });
};

type PullRequest = Material & { readonly closingIssuesReferences: readonly ClosedIssue[] };

const pullRequestIn = (body: string): PullRequest | null => {
  const number = pullRequestOf(body);
  if (number === null) {
    return null;
  }
  const shown = run([
    "gh",
    "pr",
    "view",
    String(number),
    "--json",
    `${MATERIAL_FIELDS},closingIssuesReferences`,
  ]);
  if (shown.code === 0) {
    return JSON.parse(shown.stdout) as PullRequest;
  }
  if (shown.stderr.includes("Could not resolve to a PullRequest")) {
    return null;
  }
  throw new Failure(`gh pr view ${number} failed, ${saidBy(shown)}`);
};

const writeMaterials = (issue: DecisionIssue, nameWithOwner: string, dir: string): Materials => {
  writeRepository(dir);
  mkdirSync(join(dir, MATERIAL));
  const write = (file: string, material: Material): void => {
    writeFileSync(join(dir, file), materialText(material));
  };
  write(DECISION_FILE, issue);
  const pullRequest = pullRequestIn(issue.body);
  if (pullRequest === null) {
    return { pullRequest: false, sourceIssues: [] };
  }
  write(PULL_REQUEST_FILE, pullRequest);
  const sources = sourceIssuesOf(pullRequest.closingIssuesReferences, nameWithOwner);
  for (const { number, url } of sources) {
    write(
      sourceIssueFile(number),
      JSON.parse(runOk(["gh", "issue", "view", url, "--json", MATERIAL_FIELDS])) as Material,
    );
  }
  return { pullRequest: true, sourceIssues: sources.map(({ number }) => number) };
};

const writePage = (materials: Materials, dir: string): Answer => {
  const asked = askClaude({
    flags: [
      "--model",
      "sonnet",
      "--tools",
      "Read,Glob,Grep,Write",
      "--permission-mode",
      "acceptEdits",
      "--max-budget-usd",
      "2",
    ],
    schema: ANSWER_SCHEMA,
    prompt: promptFor(materials),
    cwd: dir,
    timeoutMs: EXPLAIN_MINUTES * MINUTE_MS,
  });
  if ("failure" in asked) {
    throw new Failure(`claude gave no explanation: ${asked.failure}`);
  }
  if (!existsSync(join(dir, PAGE))) {
    throw new Failure(`claude wrote no ${PAGE}`);
  }
  return answerOf(asked.answer as Answer);
};

const drawImage = (dir: string): void => {
  const page = { program: CHROME, dir, html: readFileSync(join(dir, PAGE), "utf8") };
  const height = measurePage(page);
  if (height === null) {
    throw new Failure("the page has no height an image can hold, from 1 to 8000 pixels");
  }
  drawPage(page, height, join(dir, IMAGE));
};

const explain = (issue: DecisionIssue, nameWithOwner: string): Answer =>
  inTemporary((dir) => {
    const answer = writePage(writeMaterials(issue, nameWithOwner, dir), dir);
    drawImage(dir);
    const body = join(dir, "comment.md");
    writeFileSync(body, commentOf(issue.number, answer));
    const posted = run(
      [
        "gh",
        "issue",
        "comment",
        issue.url,
        "--body-file",
        body,
        "--attach",
        `./${IMAGE}#${altOf(issue.number)}`,
      ],
      { cwd: dir },
    );
    if (posted.code !== 0) {
      throw new Failure(`gh issue comment failed, ${saidBy(posted)}`);
    }
    return answer;
  });

type Named = Pick<DecisionIssue, "number" | "title" | "url">;

const explainAll = (nameWithOwner: string, selection: Selection): string => {
  const explained: (Named & Answer)[] = [];
  const failed: (Named & { readonly message: string })[] = [];
  for (;;) {
    const issues = orFailure(decisionIssues);
    if (issues instanceof Failure) {
      waitMinutes(`cannot read the issues (${issues.message})`, RETRY_MINUTES);
      continue;
    }
    const next = nextOf(
      issues,
      selection,
      [...explained, ...failed].map((issue) => issue.number),
    );
    if (next === undefined) {
      return statusLine({ status: "done", explained, failed });
    }
    const named: Named = { number: next.number, title: next.title, url: next.url };
    const answer = orFailure(() => explain(next, nameWithOwner));
    if (answer instanceof Failure) {
      failed.push({ ...named, message: answer.message });
      say(`#${next.number} failed: ${answer.message}`);
    } else {
      explained.push({ ...named, ...answer });
      say(`#${next.number} explained`);
    }
  }
};

const selected = (args: readonly string[]): Selection => {
  const selection = selectionOf(args);
  if (selection === null) {
    throw new UsageError(`not a selection: ${args.join(" ")}`);
  }
  return selection;
};

const takenNow = (selection: Selection): number => {
  const taken = takenOf(decisionIssues(), selection);
  if (selection.kind === "issue" && taken === 0) {
    return stop("issue", `#${selection.number} is not an open issue labelled decision`);
  }
  return taken;
};

const check = (args: readonly string[]): string => {
  const selection = selected(args);
  const { sleep, power } = machine();
  const left = takenNow(selection);
  return statusLine({ status: left === 0 ? "none" : "ready", left, sleep, power });
};

const runAll = (args: readonly string[]): string => {
  const selection = selected(args);
  const { sleep, nameWithOwner } = machine();
  if (takenNow(selection) > 0 && sleep !== 0) {
    return stop(
      "sleep",
      `this Mac sleeps after ${sleep} minutes on AC power: run sudo pmset -c sleep 0 first`,
    );
  }
  return explainAll(nameWithOwner, selection);
};

const main = (argv: readonly string[]): string => {
  const [command, ...rest] = argv;
  switch (command) {
    case "check":
      return check(rest);
    case "run":
      return runAll(rest);
    default:
      throw new UsageError(command === undefined ? "" : `unknown subcommand: ${command}`);
  }
};

entry(import.meta.url, "explain", USAGE, main);
