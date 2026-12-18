import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pause } from "../../../scripts/clock.ts";
import { environment, run } from "../../../scripts/command.ts";
import { runOk } from "../../../scripts/open-issues.ts";
import { macSleep, type MacSleep } from "../../../scripts/pmset.ts";
import { requiredGh } from "../../../scripts/pure/gh-version.ts";
import { entry, Failure, statusLine, stop, UsageError } from "../../../scripts/status.ts";
import { drawPage, measurePage, saidBy } from "./chrome.ts";
import {
  altOf,
  ANSWER_SCHEMA,
  answerOf,
  commentOf,
  IMAGE,
  PAGE,
  nextOf,
  promptFor,
  refusalOf,
  selectionOf,
  takenOf,
  type Answer,
  type DecisionIssue,
  type Selection,
} from "./pure/explanation.ts";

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
  eli5     the eli5 plugin is not installed
  chrome   Google Chrome is not installed
  issue    #<n> is not an open issue labelled decision
  sleep    run only: issues are left and this Mac sleeps on AC power
`;

const MINUTE_MS = 60_000;
const RETRY_MINUTES = 10;
const EXPLAIN_MINUTES = 10;

const CHROME =
  process.env["EXPLAIN_CHROME"] ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const ELI5_MISSING = `the eli5 plugin is not installed. Install it with these two commands:
claude plugin marketplace add anthropics/claude-plugins-community
claude plugin install eli5@claude-community`;

type Plugin = { readonly id: string; readonly installPath: string };
type Machine = MacSleep & { readonly eli5: string };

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
  const plugins = run(["claude", "plugin", "list", "--json"], { timeoutMs: MINUTE_MS });
  if (plugins.code !== 0) {
    throw new Failure(`claude plugin list failed: ${plugins.stderr.trim()}`);
  }
  const eli5 = (JSON.parse(plugins.stdout) as readonly Plugin[]).find((plugin) =>
    plugin.id.startsWith("eli5@"),
  );
  if (eli5 === undefined) {
    return stop("eli5", ELI5_MISSING);
  }
  if (!existsSync(CHROME)) {
    return stop("chrome", `Google Chrome is not at ${CHROME}`);
  }
  return { ...mac, eli5: eli5.installPath };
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
      "number,title,url,body,comments",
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

const writePage = (issue: DecisionIssue, eli5: string, dir: string): Answer => {
  const result = run(
    [
      "claude",
      "-p",
      "--model",
      "sonnet",
      "--tools",
      "Write",
      "--permission-mode",
      "acceptEdits",
      "--strict-mcp-config",
      "--setting-sources",
      "",
      "--no-session-persistence",
      "--plugin-dir",
      eli5,
      "--max-budget-usd",
      "1",
      "--json-schema",
      ANSWER_SCHEMA,
      "--output-format",
      "json",
    ],
    {
      cwd: dir,
      input: promptFor(issue),
      env: environment({ CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" }),
      timeoutMs: EXPLAIN_MINUTES * MINUTE_MS,
    },
  );
  const answer = result.code === 0 ? answerOf(result.stdout) : null;
  if (answer === null) {
    throw new Failure(`claude gave no explanation: ${refusalOf(result.stdout) ?? saidBy(result)}`);
  }
  if (!existsSync(join(dir, PAGE))) {
    throw new Failure(`claude wrote no ${PAGE}`);
  }
  return answer;
};

const drawImage = (dir: string): void => {
  const page = { program: CHROME, dir, html: readFileSync(join(dir, PAGE), "utf8") };
  const height = measurePage(page);
  if (height === null) {
    throw new Failure("the page has no height an image can hold, from 1 to 8000 pixels");
  }
  drawPage(page, height, join(dir, IMAGE));
};

const explain = (issue: DecisionIssue, eli5: string): Answer =>
  inTemporary((dir) => {
    const answer = writePage(issue, eli5, dir);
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

const explainAll = (eli5: string, selection: Selection): string => {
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
    const answer = orFailure(() => explain(next, eli5));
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
  const { sleep, eli5 } = machine();
  if (takenNow(selection) > 0 && sleep !== 0) {
    return stop(
      "sleep",
      `this Mac sleeps after ${sleep} minutes on AC power: run sudo pmset -c sleep 0 first`,
    );
  }
  return explainAll(eli5, selection);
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
