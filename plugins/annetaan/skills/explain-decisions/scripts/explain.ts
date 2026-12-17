import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pause } from "../../../scripts/clock.ts";
import { environment, run } from "../../../scripts/command.ts";
import { runOk } from "../../../scripts/open-issues.ts";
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
  promptFor,
  refusalOf,
  waitingOf,
  type Answer,
  type DecisionIssue,
} from "./pure/explanation.ts";
import { hoursOf, minutesUntilOpen, type Hours } from "./pure/hours.ts";
import { acSleepOf } from "./pure/pmset.ts";
import { KEEP_DEFAULT, keepOf, waitWhyOf, type RoomLine } from "../../../scripts/pure/room.ts";

const USAGE = `usage: explain.sh check                         what is missing, how many issues wait, and how this Mac sleeps
       explain.sh run [--hours <from>-<to>] [--keep <n>]
                                                explain every open decision issue that has no explanation yet

Each prints one JSON object and exits 0. Exit 1 is a usage error or an unexpected failure, with
"explain: <message>" on stderr.

check   {"status":"ready"|"none","left","sleep","power":"ac"|"battery"}. left: the open issues labelled decision
        without an explanation, none when 0. sleep: the minutes under AC Power in pmset -g custom, 0 for never.
run     {"status":"done","explained":[{"number","title","url","verdict":"close"|"look","line"}],
        "failed":[{"number","title","url","message"}]}, once no issue is left. It prints one line per step on
        stderr. Before each issue it runs room.sh check --keep <n>, which reads the 5-hour and 7-day usage
        windows, and works only when both are under their lines. A line runs straight from right after a
        reset to just before the next: the 5-hour one from 20% to 80%, whatever --keep is, and the 7-day one
        from 50% to 100% less keep, or flat at 100% less keep when keep is 50 or more. Otherwise it waits until
        room.sh says, 10 minutes when the usage cannot be read. --keep is the whole percent of the 7-day window
        left unused, 0 to 100, 10 without it. --hours 22-7 also keeps it to those hours of the day. A failed
        issue is not tried again in the same run.
Stops: {"status":"stop","reason","message"} with reason
  macos    pmset is missing, or shows no sleep value under AC Power
  gh       gh is missing or too old
  gh-auth  gh is not logged in
  repo     this directory belongs to no repository on GitHub
  eli5     the eli5 plugin is not installed
  chrome   Google Chrome is not installed
  sleep    run only: issues are left and this Mac sleeps on AC power
`;

const MINUTE_MS = 60_000;
const ROOM = resolve(import.meta.dirname, "../../../scripts/room.sh");
const RETRY_MINUTES = 10;
const EXPLAIN_MINUTES = 10;

const CHROME =
  process.env["EXPLAIN_CHROME"] ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const ELI5_MISSING = `the eli5 plugin is not installed. Install it with these two commands:
claude plugin marketplace add anthropics/claude-plugins-community
claude plugin install eli5@claude-community`;

type Plugin = { readonly id: string; readonly installPath: string };
type Machine = { readonly sleep: number; readonly power: "ac" | "battery"; readonly eli5: string };

const inTemporary = <T>(work: (dir: string) => T): T => {
  const dir = mkdtempSync(join(tmpdir(), "explain-decisions-"));
  try {
    return work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
};

const machine = (): Machine => {
  const custom = run(["pmset", "-g", "custom"]);
  const sleep = custom.code === 0 ? acSleepOf(custom.stdout) : null;
  if (sleep === null) {
    return stop(
      "macos",
      "pmset shows no sleep value under AC Power: this skill runs on macOS only",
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
  const source = runOk(["pmset", "-g", "batt"]).split("\n")[0] ?? "";
  return {
    sleep,
    power: source.includes("'AC Power'") ? "ac" : "battery",
    eli5: eli5.installPath,
  };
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

const waitUntil = (why: string, untilMs: number): void => {
  say(`${why}: waiting until ${new Date(untilMs).toLocaleString()}`);
  for (let now = Date.now(); now < untilMs; now = Date.now()) {
    pause(Math.min(MINUTE_MS, untilMs - now));
  }
};

const waitMinutes = (why: string, minutes: number): void => {
  waitUntil(why, Date.now() + minutes * MINUTE_MS);
};

const roomCheck = (keep: number): RoomLine =>
  JSON.parse(runOk([ROOM, "check", "--keep", String(keep)])) as RoomLine;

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

type Options = { readonly hours: Hours | null; readonly keep: number };

const explainAll = (eli5: string, { hours, keep }: Options): string => {
  const explained: (Named & Answer)[] = [];
  const failed: (Named & { readonly message: string })[] = [];
  for (;;) {
    const issues = orFailure(decisionIssues);
    if (issues instanceof Failure) {
      waitMinutes(`cannot read the issues (${issues.message})`, RETRY_MINUTES);
      continue;
    }
    const left = waitingOf(
      issues,
      [...explained, ...failed].map((issue) => issue.number),
    );
    const [next] = left;
    if (next === undefined) {
      return statusLine({ status: "done", explained, failed });
    }
    const clock = new Date();
    const closedFor =
      hours === null ? 0 : minutesUntilOpen(hours, clock.getHours() * 60 + clock.getMinutes());
    if (closedFor > 0) {
      waitMinutes(`${left.length} left, outside the hours given`, closedFor);
      continue;
    }
    const room = roomCheck(keep);
    if (room.status === "wait") {
      waitUntil(`${left.length} left, ${waitWhyOf(room)}`, Date.parse(room.until));
      continue;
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

const check = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("check takes no argument");
  }
  const { sleep, power } = machine();
  const left = waitingOf(decisionIssues(), []).length;
  return statusLine({ status: left === 0 ? "none" : "ready", left, sleep, power });
};

const OPTIONS_USAGE =
  "give --hours <from>-<to>, two different whole hours from 0 to 23, and --keep <n>, a whole percent from 0 to 100, each at most once";

const optionsOf = (args: readonly string[]): Options => {
  const given = new Map<string, string>();
  for (let at = 0; at < args.length; at += 2) {
    const flag = args[at] ?? "";
    const value = args[at + 1];
    if (!["--hours", "--keep"].includes(flag) || value === undefined || given.has(flag)) {
      throw new UsageError(OPTIONS_USAGE);
    }
    given.set(flag, value);
  }
  const hoursText = given.get("--hours");
  const keepText = given.get("--keep");
  const hours = hoursText === undefined ? null : hoursOf(hoursText);
  const keep = keepText === undefined ? KEEP_DEFAULT : keepOf(keepText);
  if ((hoursText !== undefined && hours === null) || keep === null) {
    throw new UsageError(OPTIONS_USAGE);
  }
  return { hours, keep };
};

const runAll = (args: readonly string[]): string => {
  const options = optionsOf(args);
  const { sleep, eli5 } = machine();
  if (sleep !== 0 && waitingOf(decisionIssues(), []).length > 0) {
    return stop(
      "sleep",
      `this Mac sleeps after ${sleep} minutes on AC power: run sudo pmset -c sleep 0 first`,
    );
  }
  return explainAll(eli5, options);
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
