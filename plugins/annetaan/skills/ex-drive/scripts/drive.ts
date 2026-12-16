import { join, resolve } from "node:path";
import { mainWorktree } from "../../../scripts/clone.ts";
import { environment, run, type RunOptions } from "../../../scripts/command.ts";
import {
  originDefault,
  readGithub,
  repo,
  runOk,
  settingsAt,
} from "../../../scripts/open-issues.ts";
import { readExpressNext } from "../../../scripts/project.ts";
import { pause } from "../../../scripts/clock.ts";
import { runDecisionTitles } from "../../../scripts/pure/decisions-file.ts";
import { parseExcludeLabels } from "../../../scripts/pure/exclude-labels.ts";
import { KEEP_DEFAULT, keepOf, type RoomLine } from "../../../scripts/pure/room.ts";
import { SETTINGS_PATH } from "../../../scripts/pure/settings-file.ts";
import { entry, Failure, statusLine, stop, UsageError } from "../../../scripts/status.ts";
import {
  childRun,
  CLONE_LABEL,
  countOf,
  DEFAULT_RUNS,
  DRIVE_TAB,
  driveLabels,
  driveTerminalOf,
  HELD_LABEL,
  heldUntilOf,
  KEEP_LABEL,
  keepLabelOf,
  localIsoOf,
  remoteName,
  ROLE_LABEL,
  roleOf,
  RUNS_LABEL,
  serveArgv,
  STALE_LABEL,
  shownOf,
  spaceOf,
  topicOf,
  WAIT_SECONDS,
  WAIT_TURN_SECONDS,
  waitParentsOf,
  waitStep,
  type HcAnswer,
  type WaitAnswer,
  type AppSpace,
  type CoreDetail,
} from "./pure/herdr.ts";
import {
  cleanupWaits,
  parentsToRead,
  plan,
  waitsOf,
  type CleanupTarget,
  type IssueEnd,
  type NextRead,
  type TickState,
} from "./pure/pick.ts";

const USAGE = `usage: drive.sh start [--runs <n>] [--keep <n>]   open the drive of this clone in the tab ex-drive of this Herdr.app space
       drive.sh tick                               one round of the drive, run only by the drive session in its own terminal
       drive.sh wait                               wait for news of the runs, run only by the drive session in its own terminal

Each prints one JSON object and exits 0. Exit 1 is a usage error or an unexpected failure, with
"drive: <message>" on stderr.

start   {"status":"started"|"restarted","terminal","tab":"ex-drive","session","runs","keep"}: the drive session
        runs in a new tab, with Remote Control named session. restarted: a drive terminal of this clone was there
        but its Claude Code had ended, so it was ended first. runs is how many runs go at once, ${DEFAULT_RUNS} without
        --runs. keep is the whole percent, 0 to 100, of the 5-hour and 7-day usage windows that room.sh check
        leaves unused before the drive starts anything, ${KEEP_DEFAULT} without --keep. Both live in the drive
        terminal's labels ${RUNS_LABEL} and ${KEEP_LABEL}.
        {"status":"running","terminal","space","runs","keep"}: a live drive of this clone runs in terminal of
        space; --runs and --keep set its runs and keep.
tick    {"status":"going","runs","started","closed","going"}: a terminal still works, or a run started now.
        {"status":"held","runs","keep","reason":"usage"|"unread","until","fiveHour"?,"sevenDay"?,"closed","going"}:
        something could start, but room.sh check --keep <keep>, run once per tick that has something to start,
        said wait, so nothing started; runs going go on. reason, keep, fiveHour and sevenDay are room.sh's, the
        windows only with usage, each {"usedPercent","resetsAt"}. until is room.sh's time to look again, in ISO
        8601 with this machine's offset, kept in the drive terminal's label ${HELD_LABEL}, which every tick that
        is not held removes.
        {"status":"idle","runs","started":[],"closed","digest"}: nothing works and nothing can start.
        started: [{"kind":"workflow"|"pj-auto"|"deps","issue","url","terminal","session"}]
        closed:  [{"kind","issue","url","terminal"}], the runs that finished, killed and removed
        going:   [{"kind","issue","url","terminal","status":"working"|"idle"|"none"}]
        digest:  {"since","merged":[{"number","title","url","closes","decisions"}],
                 "decisions":[{"number","title","url"}],"waits":[...]}. since: when the drive terminal was
                 created. merged: the pull requests merged into the default branch since then, with the issues
                 each closes and the titles of its ## Run decisions section, [] without one. decisions: the
                 open issues labelled decision created since then. waits, each with why:
                 asks, error, ended, exited  {"url","terminal","session","prs":[{"url","draft","state"}]}, a run
                                             that holds its issue until its tab is closed
                 deps      {"terminal","session","status":"blocked"|"error"}, the ex-deps tab waits on the user,
                           and no round picks until it is answered or its tab is closed
                 unjudged  {"issues"}, issues of the set still stale after this round's ex-deps, left out of the
                           pick. With nothing going, tick starts another ex-deps for them instead of going idle,
                           once per stale set (the sha256 kept in the drive's annetaan.ex-drive.stale label)
                 hold      {"url","blocks"}, an open ask, decision or excluded issue and the issues it holds back
                 project   {"url","next":"user"|"stop","reason","issues"}, a parent free to start whose
                           project.sh --next --express names no step for ex-pj-auto, or stops with reason
                 taken     {"url","prs"}, a plain issue labelled doing that no drive terminal holds
                 cleanup   {"target","url"}, a merged target cleanup.sh list still holds
wait    {"status":"woke"}: a run or ex-deps terminal of this clone ended a turn, blocked, erred or exited, or
        someone typed into the drive, or the time in ${HELD_LABEL} came, at once when it is already past.
        {"status":"timeout"}: nothing happened within ${WAIT_SECONDS} seconds.
        {"status":"none"}: no run or ex-deps terminal of this clone lives and no end of one is unread, so
        nothing is left to wait on. Never while ${HELD_LABEL} is there: then wait goes on looking every
        ${WAIT_TURN_SECONDS} seconds until that time or the ${WAIT_SECONDS} seconds.
        It waits as the drive, and as each earlier drive whose runs are still there, ${WAIT_TURN_SECONDS} seconds
        each in turn, never past the time in ${HELD_LABEL}.
Stops: {"status":"stop","reason","message"} with reason
  not-in-herdr  start ran outside a terminal of a Herdr.app space
  not-a-clone   start ran outside a git clone
  express-off   express mode is off in this repository
  gh-auth       gh is not logged in
  not-drive     tick or wait ran outside the drive terminal
  settings      exclude-labels in ${SETTINGS_PATH} cannot be read, with problems
  herdr         Herdr.app or herdr-core refused a step, or is not running
`;

const parsed = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new Failure(`${what} did not print JSON: ${text.trim()}`);
  }
};

const app = <T>(args: readonly string[]): T => {
  const result = run(["herdr-app", ...args]);
  if (result.code !== 0) {
    const text = result.stdout.trim() === "" ? result.stderr.trim() : result.stdout.trim();
    return stop("herdr", text);
  }
  return parsed(result.stdout, `herdr-app ${args.join(" ")}`) as T;
};

type CoreError = { readonly kind: string; readonly message: string };

const coreResult = <T>(
  args: readonly [string, ...string[]],
  options: RunOptions = {},
): { readonly ok: T } | { readonly error: CoreError } => {
  const what = `hc ${args.join(" ")}`;
  const [command, ...rest] = args;
  const result = run(["hc", command, "--json", ...rest], options);
  if (result.code !== 0) {
    const error = (parsed(result.stderr, what) as { readonly error?: CoreError }).error;
    if (error === undefined) {
      throw new Failure(`${what} failed: ${result.stderr.trim()}`);
    }
    return { error };
  }
  return { ok: parsed(result.stdout, what) as T };
};

const core = <T>(args: readonly [string, ...string[]], options: RunOptions = {}): T => {
  const result = coreResult<T>(args, options);
  return "error" in result ? stop("herdr", result.error.message) : result.ok;
};

const asTerminal = (address: string): RunOptions => ({
  env: environment({ HC_TERMINAL_ID: address }),
});

type Listed = { readonly address: string; readonly agent?: string | null };

const listed = (
  labels: readonly string[],
  all: boolean,
  options: RunOptions = {},
): readonly Listed[] =>
  core<{ readonly terminals: readonly Listed[] }>(
    ["ls", ...(all ? ["--all"] : []), ...labels.flatMap((label) => ["--label", label])],
    options,
  ).terminals;

const spaces = (): readonly AppSpace[] =>
  app<{ readonly spaces: readonly AppSpace[] }>(["ls"]).spaces;

const plugin = resolve(import.meta.dirname, "../../..");

const expressOn = (main: string): boolean =>
  (
    parsed(runOk([join(plugin, "scripts/level.sh"), "show", main]), "level.sh show") as {
      readonly express?: unknown;
    }
  ).express === true;

const EXPRESS_OFF =
  "express mode is off in this repository: it needs express: true and decisions: issue or pr; /annetaan:settings sets both";

const FLAGS = ["--runs", "--keep"];

const askedOf = (
  args: readonly string[],
): { readonly runs: number | null; readonly keep: number | null } => {
  const flags = args.flatMap((flag, i) => (i % 2 === 0 ? [flag] : []));
  const valueOf = (flag: string): string | undefined => {
    const at = args.indexOf(flag);
    return at === -1 ? undefined : (args[at + 1] ?? "");
  };
  const runsText = valueOf("--runs");
  const keepText = valueOf("--keep");
  const runs = runsText === undefined ? null : countOf(runsText);
  const keep = keepText === undefined ? null : keepOf(keepText);
  if (
    args.length % 2 !== 0 ||
    flags.some((flag) => !FLAGS.includes(flag)) ||
    new Set(flags).size !== flags.length ||
    (runsText !== undefined && runs === null) ||
    (keepText !== undefined && keep === null)
  ) {
    throw new UsageError(
      "give --runs <n>, a whole number from 1, and --keep <n>, a whole percent from 0 to 100, each at most once",
    );
  }
  return { runs, keep };
};

const start = (args: readonly string[]): string => {
  const asked = askedOf(args);
  const self = process.env["HC_TERMINAL_ID"];
  if (self === undefined || self === "") {
    return stop(
      "not-in-herdr",
      "HC_TERMINAL_ID is not set: run this inside a terminal of a Herdr.app space",
    );
  }
  const all = spaces();
  const space = spaceOf(all, self);
  if (space === undefined) {
    return stop("not-in-herdr", `terminal ${self} is in no space of Herdr.app`);
  }
  const main = mainWorktree();
  if (main === null) {
    return stop("not-a-clone", "run this inside a git clone");
  }
  if (!expressOn(main)) {
    return stop("express-off", EXPRESS_OFF);
  }
  const auth = run(["gh", "auth", "status"]);
  if (auth.code !== 0) {
    return stop("gh-auth", (auth.stderr.trim() || auth.stdout.trim()).split("\n")[0] ?? "");
  }
  const drives = listed([`${ROLE_LABEL}=drive`, `${CLONE_LABEL}=${main}`], false);
  const live = drives.find((drive) => drive.agent === "claude-code");
  if (live !== undefined) {
    const relabels = [
      ...(asked.runs === null ? [] : [`${RUNS_LABEL}=${asked.runs}`]),
      ...(asked.keep === null ? [] : [`${KEEP_LABEL}=${asked.keep}`]),
    ];
    if (relabels.length > 0) {
      core(["label", live.address, ...relabels]);
    }
    const detail = core<CoreDetail>(["get", live.address]);
    return statusLine({
      status: "running",
      terminal: live.address,
      space: spaceOf(all, live.address)?.name ?? null,
      runs: countOf(detail.labels?.[RUNS_LABEL]) ?? DEFAULT_RUNS,
      keep: keepLabelOf(detail),
    });
  }
  const dead = drives[0];
  if (dead !== undefined) {
    core(["kill", dead.address]);
  }
  const runs = asked.runs ?? DEFAULT_RUNS;
  const keep = asked.keep ?? KEEP_DEFAULT;
  const { terminal } = app<{ readonly terminal: string }>([
    "do",
    "tab.new",
    JSON.stringify({
      space: space.id,
      name: DRIVE_TAB,
      folder: main,
      argv: serveArgv(space.name, plugin, join(import.meta.dirname, "drive.sh")),
      focus: false,
    }),
  ]);
  core(["label", terminal, ...driveLabels(main, runs, keep)]);
  return statusLine({
    status: dead === undefined ? "started" : "restarted",
    terminal,
    tab: DRIVE_TAB,
    session: remoteName(space.name, DRIVE_TAB),
    runs,
    keep,
  });
};

type EndNode = {
  readonly number: number;
  readonly url: string;
  readonly state: string;
  readonly closedAt: string | null;
  readonly closedByPullRequestsReferences: {
    readonly nodes: readonly {
      readonly url: string;
      readonly isDraft: boolean;
      readonly state: string;
    }[];
  };
};

const readEnds = (full: string, numbers: readonly number[]): ReadonlyMap<number, IssueEnd> => {
  if (numbers.length === 0) {
    return new Map();
  }
  const fields = numbers.map(
    (n) =>
      `i${n}: issue(number: ${n}) { number url state closedAt closedByPullRequestsReferences(first: 20, includeClosedPrs: true) { nodes { url isDraft state } } }`,
  );
  const slash = full.indexOf("/");
  const got = parsed(
    runOk([
      "gh",
      "api",
      "graphql",
      "-f",
      `query=query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${fields.join(" ")}}}`,
      "-f",
      `owner=${full.slice(0, slash)}`,
      "-f",
      `name=${full.slice(slash + 1)}`,
    ]),
    "gh api graphql",
  ) as { readonly data?: { readonly repository?: Readonly<Record<string, EndNode | null>> } };
  return new Map(
    Object.values(got.data?.repository ?? {}).flatMap((node) =>
      node === null
        ? []
        : [
            [
              node.number,
              {
                number: node.number,
                url: node.url,
                open: node.state === "OPEN",
                closedAtMs: node.closedAt === null ? null : Date.parse(node.closedAt),
                prs: node.closedByPullRequestsReferences.nodes.map((pr) => ({
                  url: pr.url,
                  draft: pr.isDraft,
                  state: pr.state,
                })),
              },
            ] as const,
          ],
    ),
  );
};

const readNext = (parent: number, main: string): NextRead => {
  try {
    return readExpressNext(parent, main);
  } catch (error) {
    if (error instanceof Failure) {
      return { failure: error.message };
    }
    throw error;
  }
};

type Ref = { readonly url: string };

const mergedSince = (branch: string, since: string): readonly unknown[] =>
  (
    parsed(
      runOk([
        "gh",
        "pr",
        "list",
        "--state",
        "merged",
        "--base",
        branch,
        "--search",
        `merged:>=${since}`,
        "--limit",
        "100",
        "--json",
        "number,title,url,closingIssuesReferences,body",
      ]),
      "gh pr list",
    ) as readonly {
      readonly number: number;
      readonly title: string;
      readonly url: string;
      readonly closingIssuesReferences: readonly Ref[];
      readonly body: string;
    }[]
  ).map((pr) => ({
    number: pr.number,
    title: pr.title,
    url: pr.url,
    closes: pr.closingIssuesReferences.map((issue) => issue.url),
    decisions: runDecisionTitles(pr.body),
  }));

const decisionsSince = (since: string): unknown =>
  parsed(
    runOk([
      "gh",
      "issue",
      "list",
      "--state",
      "open",
      "--label",
      "decision",
      "--search",
      `created:>=${since}`,
      "--limit",
      "100",
      "--json",
      "number,title,url",
    ]),
    "gh issue list",
  );

const cleanupTargets = (main: string): readonly CleanupTarget[] => {
  const result = run([join(plugin, "scripts/cleanup.sh"), "list"], { cwd: main });
  if (result.code !== 0) {
    throw new Failure(`cleanup.sh list failed: ${result.stderr.trim()}`);
  }
  return (
    (parsed(result.stdout, "cleanup.sh list") as { readonly targets?: readonly CleanupTarget[] })
      .targets ?? []
  );
};

const roomCheck = (keep: number): RoomLine =>
  parsed(
    runOk([join(plugin, "scripts/room.sh"), "check", "--keep", String(keep)]),
    "room.sh check",
  ) as RoomLine;

const readSpent = (self: string, address: string): CoreDetail => {
  const first = core<CoreDetail>(["get", address]);
  const parent = first.parent ?? null;
  if (parent === null || parent === self) {
    return first;
  }
  const again = coreResult<CoreDetail>(["get", address], asTerminal(parent));
  if (!("error" in again)) {
    return again.ok;
  }
  return again.error.kind === "not_found" ? first : stop("herdr", again.error.message);
};

const tick = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("tick takes no argument");
  }
  const self = process.env["HC_TERMINAL_ID"];
  if (self === undefined || self === "") {
    return stop("not-drive", "HC_TERMINAL_ID is not set: tick runs only in the drive terminal");
  }
  const own = core<CoreDetail>(["get", self]);
  const main = own.labels?.[CLONE_LABEL];
  if (roleOf(own) !== "drive" || main === undefined) {
    return stop("not-drive", `terminal ${self} is not the drive terminal of a clone`);
  }
  const runs = countOf(own.labels?.[RUNS_LABEL]) ?? DEFAULT_RUNS;
  if (!expressOn(main)) {
    return stop("express-off", EXPRESS_OFF);
  }
  const all = spaces();
  const space = spaceOf(all, self);
  if (space === undefined) {
    return stop("herdr", `the drive terminal ${self} is in no space of Herdr.app`);
  }
  const origin = originDefault(main);
  const settings = parseExcludeLabels(settingsAt(main, origin.sha));
  if ("problems" in settings) {
    return stop("settings", `exclude-labels in ${SETTINGS_PATH} cannot be read`, {
      problems: settings.problems,
    });
  }
  const full = repo();
  const github = readGithub(full, settings.excludeLabels);
  const terminals = listed([`${CLONE_LABEL}=${main}`], true)
    .filter((found) => found.address !== self)
    .flatMap((found) => driveTerminalOf(readSpent(self, found.address)) ?? []);
  const taken = github.issues
    .filter((issue) => issue.inSet && !issue.project && issue.labels.includes("doing"))
    .map((issue) => issue.number);
  const ends = readEnds(full, [
    ...new Set([...terminals.flatMap((t) => (t.issue === null ? [] : [t.issue])), ...taken]),
  ]);
  const state: TickState = {
    runs,
    terminals,
    ends,
    shown: shownOf(all),
    issues: github.issues,
    lastStale: own.labels?.[STALE_LABEL] ?? null,
  };
  const nexts = new Map(parentsToRead(state).map((n) => [n, readNext(n, main)] as const));
  const planned = plan(state, nexts);
  const closed = planned.round.judged.flatMap(({ terminal, outcome }) => {
    if (outcome !== "finished" && outcome !== "released") {
      return [];
    }
    if (terminal.live) {
      core(["kill", terminal.terminal]);
    }
    core(["rm", terminal.terminal]);
    return outcome === "finished"
      ? [
          {
            kind: terminal.kind,
            issue: terminal.issue,
            url: terminal.issue === null ? null : (ends.get(terminal.issue)?.url ?? null),
            terminal: terminal.terminal,
          },
        ]
      : [];
  });
  const going = planned.round.judged.flatMap(({ terminal, outcome }) =>
    outcome === "going"
      ? [
          {
            kind: terminal.kind,
            issue: terminal.issue,
            url: terminal.issue === null ? null : (ends.get(terminal.issue)?.url ?? null),
            terminal: terminal.terminal,
            status: terminal.status ?? "none",
          },
        ]
      : [],
  );
  const room = planned.starts.length === 0 ? null : roomCheck(keepLabelOf(own));
  if (room !== null && room.status === "wait") {
    const until = Date.parse(room.until);
    const held = localIsoOf(until, -new Date(until).getTimezoneOffset());
    core(["label", self, `${HELD_LABEL}=${held}`]);
    return statusLine({
      status: "held",
      runs,
      keep: room.keep,
      reason: room.reason,
      until: held,
      ...(room.reason === "usage" ? { fiveHour: room.fiveHour, sevenDay: room.sevenDay } : {}),
      closed,
      going,
    });
  }
  if (own.labels?.[HELD_LABEL] !== undefined) {
    core(["label", self, `${HELD_LABEL}=`]);
  }
  if (planned.starts.some((s) => s.kind === "deps")) {
    core(["label", self, `${STALE_LABEL}=${planned.staleHash}`]);
  }
  const started = planned.starts.map((s) => ({
    ...s,
    terminal: core<{ readonly address: string }>(childRun(main, space, s)).address,
    session: remoteName(space.name, topicOf(s)),
  }));
  if (!planned.idle) {
    return statusLine({ status: "going", runs, started, closed, going });
  }
  const since = new Date(own.created_ms).toISOString();
  return statusLine({
    status: "idle",
    runs,
    started: [],
    closed,
    digest: {
      since,
      merged: mergedSince(origin.branch, since),
      decisions: decisionsSince(since),
      waits: [...waitsOf(state, nexts, space.name), ...cleanupWaits(cleanupTargets(main))],
    },
  });
};

const waitOn = (parent: string, seconds: number): HcAnswer => {
  const result = coreResult<{ readonly reason: string; readonly children: readonly unknown[] }>(
    ["wait", "--children", "any", parent, "--timeout", String(seconds)],
    asTerminal(parent),
  );
  if ("error" in result) {
    return result.error.kind === "not_found" ? "gone" : stop("herdr", result.error.message);
  }
  if (result.ok.reason === "timeout") {
    return "timeout";
  }
  return result.ok.children.length > 0 || result.ok.reason === "message" ? "news" : "empty";
};

const wait = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("wait takes no argument");
  }
  const self = process.env["HC_TERMINAL_ID"];
  if (self === undefined || self === "") {
    return stop("not-drive", "HC_TERMINAL_ID is not set: wait runs only in the drive terminal");
  }
  const nobody: RunOptions = {
    env: Object.fromEntries(
      Object.entries(process.env).flatMap(([key, value]) =>
        key === "HC_TERMINAL_ID" || value === undefined ? [] : [[key, value]],
      ),
    ),
  };
  const own = core<CoreDetail>(["get", self], nobody);
  const main = own.labels?.[CLONE_LABEL];
  if (roleOf(own) !== "drive" || main === undefined) {
    return stop("not-drive", `terminal ${self} is not the drive terminal of a clone`);
  }
  const parents = waitParentsOf(
    self,
    listed([`${CLONE_LABEL}=${main}`], true, nobody)
      .filter((found) => found.address !== self)
      .flatMap((found) => driveTerminalOf(core<CoreDetail>(["get", found.address], nobody)) ?? []),
  );
  const began = Date.now();
  const heldUntil = heldUntilOf(own);
  const heldIn = heldUntil === null ? null : heldUntil - began;
  const answers: WaitAnswer[] = [];
  for (;;) {
    const step = waitStep(parents, answers, Date.now() - began, heldIn);
    if (step.status === "pause") {
      pause(step.seconds * 1000);
      answers.push({ parent: null, seconds: step.seconds, answer: "paused" });
    } else if (step.status === "wait") {
      answers.push({
        parent: step.parent,
        seconds: step.seconds,
        answer: waitOn(step.parent, step.seconds),
      });
    } else {
      return statusLine({ status: step.status });
    }
  }
};

const main = (argv: readonly string[]): string => {
  const [command, ...rest] = argv;
  switch (command) {
    case "start":
      return start(rest);
    case "tick":
      return tick(rest);
    case "wait":
      return wait(rest);
    default:
      throw new UsageError(command === undefined ? "" : `unknown subcommand: ${command}`);
  }
};

entry(import.meta.url, "drive", USAGE, main);
