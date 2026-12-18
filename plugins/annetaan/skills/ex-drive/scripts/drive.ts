import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { mainWorktree } from "../../../scripts/clone.ts";
import { environment, run, type RunOptions } from "../../../scripts/command.ts";
import { filed, LABELS } from "../../../scripts/issue.ts";
import {
  DASHBOARD_LABEL,
  originDefault,
  readGithub,
  repo,
  runOk,
  settingsAt,
  type Issue,
} from "../../../scripts/open-issues.ts";
import { macSleep } from "../../../scripts/pmset.ts";
import { readExpressNext } from "../../../scripts/project.ts";
import { pause } from "../../../scripts/clock.ts";
import {
  DRIVE_HEARTBEAT_PREFIX,
  DRIVE_LOCK_PREFIX,
} from "../../../scripts/pure/comment-markers.ts";
import { ROLE_LABEL, roleOf, type CoreDetail } from "../../../scripts/pure/drive-terminal.ts";
import { runDecisionTitles } from "../../../scripts/pure/decisions-file.ts";
import { parseExcludeLabels } from "../../../scripts/pure/exclude-labels.ts";
import {
  KEEP_DEFAULT,
  keepOf,
  type RoomLine,
  type WindowLine,
} from "../../../scripts/pure/room.ts";
import { IMPOSSIBLE_FILE, parseImpossibleFile } from "../../../scripts/pure/impossible.ts";
import { parseRecord } from "../../../scripts/pure/run-record.ts";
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
  heldLineOf,
  KEEP_LABEL,
  keepLabelOf,
  localIsoOf,
  remoteName,
  lookFits,
  RUNS_LABEL,
  serveArgv,
  SHOWN_LABEL,
  STALE_LABEL,
  shownOf,
  spaceOf,
  topicOf,
  POLL_SECONDS,
  WAIT_TURN_SECONDS,
  WAIT_CEILING_SECONDS,
  waitStep,
  type HcAnswer,
  type HeldLine,
  type WaitAnswer,
  type WokeBy,
  type AppSpace,
  type DriveTerminal,
} from "./pure/herdr.ts";
import {
  assignedTo,
  byHand,
  claimStep,
  claimWinner,
  sameLogin,
  type Claim,
  type TimelineAssignEvent,
} from "./pure/claim.ts";
import {
  contestedIssuesOf,
  deadTakeoverIssuesOf,
  heartbeatAt,
  HEARTBEAT_STALE_MS,
  LOCK_TTL_MS,
  lockStateOf,
  lowestKept,
  MERGED_WINDOW_MS,
  othersOf,
  ownHeartbeatIssuesOf,
  parseHeartbeats,
  parseLockComments,
  renderDashboardBody,
  renderHeartbeat,
  renderLockBody,
  resolveDashboard,
  snapshotOf,
  type Announcement,
  type DashboardComment,
  type KeptDashboard,
  type LockState,
  type MachineHeartbeat,
} from "./pure/dashboard.ts";
import {
  dealt,
  needsReading,
  PASSED_LIMIT_MS,
  READING_FRESH_MS,
  type Deal,
  type Weekly,
} from "./pure/deal.ts";
import {
  cleanupWaits,
  dashboardParentsToRead,
  dashboardWaitsOf,
  parentsToRead,
  plan,
  waitsOf,
  type CleanupTarget,
  type IssueEnd,
  type NextRead,
  type TickState,
} from "./pure/pick.ts";
import { renderReturnComment, returnContextOf, type ReturnOutcome } from "./pure/return-comment.ts";
import {
  hasEvents,
  reportKeyOf,
  type Decision,
  type Going,
  type Listing,
  type Merged,
  type Report,
  type Returned,
  type Started,
} from "./pure/report.ts";

const USAGE = `usage: drive.sh start [--runs <n>] [--keep <n>]   open the drive of this clone in the tab ex-drive of this Herdr.app space
       drive.sh tick                               one round of the drive, run only by the drive session in its own terminal
       drive.sh wait                               run rounds until the drive has something to say, run only by the drive session in its own terminal

Each prints one JSON object and exits 0. Exit 1 is a usage error or an unexpected failure, with
"drive: <message>" on stderr.

start   {"status":"started"|"restarted","terminal","tab":"ex-drive","session","runs","keep","mac"}: the drive session
        runs in a new tab, with Remote Control named session. restarted: a drive terminal of this clone was there
        but its Claude Code had ended, so it was ended first. Either way the ended run and ex-deps terminals of
        this clone are removed first, so the new drive takes their issues over through its heartbeat. runs is
        how many runs go at once, ${DEFAULT_RUNS} without --runs. keep is the whole percent, 0 to 100, of the
        7-day usage window that room.sh check leaves unused before the drive starts anything, ${KEEP_DEFAULT} without
        --keep. It always leaves 20% of the 5-hour one. On a plan with no 5-hour limit the 7-day window alone
        decides. runs and keep live in the drive terminal's labels ${RUNS_LABEL} and ${KEEP_LABEL}.
        {"status":"running","terminal","space","runs","keep","mac"}: a live drive of this clone runs in terminal
        of space; --runs and --keep set its runs and keep, and --keep also removes ${HELD_LABEL}, so its next
        round reads the usage at the new keep.
        mac, in both: {"sleep","power":"ac"|"battery"}, how this Mac sleeps. sleep is the minutes under AC Power
        in pmset -g custom, 0 for never. null where pmset gives no such value; the drive starts all the same.
tick    Keeps one open issue labelled ${DASHBOARD_LABEL} as the dashboard of every drive of the repository: it
        reopens the lowest closed one or creates one when none is open, and closes every open one but the lowest.
        Each drive keeps one heartbeat comment there with the issues it holds, and edits it first in every tick,
        before it reads the comments and then the issues it decides from. An issue a heartbeat untouched
        for ${HEARTBEAT_STALE_MS / 60_000} minutes lists is taken over by another login; one the drive's own heartbeat lists, assigned
        to it and labelled driving, is taken over by the drive itself. A plain issue labelled doing is a person's: no
        drive takes it over, starts it or goes on running it. Each tick takes driving off every open plain issue that
        carries both. A takeover from another login first writes "Taking over: #<n> from <login>" into the drive's
        own heartbeat, reads the comments again, and is dropped with nothing written on the issue when the other
        heartbeat was edited or gives the issue back meanwhile. Before the drive gives an issue back, it writes
        "Giving back: #<n>" into its own heartbeat and reads the comments again. When another heartbeat
        announces by then that it takes the issue from this login, the drive writes nothing on the issue, closes the
        tab and keeps the issue in its own heartbeat. No drive takes over an issue that a silent heartbeat gives back. An issue another heartbeat announces
        it takes from this login is not this drive's to run: it closes a live run on it, starts none, writes
        nothing on it and keeps it in its own heartbeat while it is still assigned. No drive starts an announced
        issue that is assigned to nobody. ex-deps starts only under the lock comment
        "${DRIVE_LOCK_PREFIX}<login> (updated <time>)" on the dashboard, and only when the set of stale issues
        changed. The lock comment carries its update time, every tick refreshes it while this drive's ex-deps
        works, and it lapses ${LOCK_TTL_MS / 60_000} minutes after its last refresh. A run starts only after the
        drive's login won the claim on its issue. The drive reads the issue again, and drops the claim or the takeover
        with nothing written on it when a person labelled the plain issue doing since the tick read it. Then it takes
        the silent login off in a takeover, assigns the issue to its own and reads the issue once more. When
        another login's assigned event is the earliest, or the issue carries ask by then, because another drive
        returned it meanwhile, it takes its login off. When its login is not on the issue any more, or a person took
        the plain issue and labelled it doing, it writes nothing more and starts nothing. Otherwise it adds driving
        and starts the run. A run that stopped is returned on its issue: the drive announces the give-back, reads the
        issue, posts a comment when it still holds the issue, adds the label ask, takes its login and driving off and
        removes the tab. When a person took the plain issue and labelled it doing by then, it writes nothing on the
        issue and removes the tab. An issue labelled ask and driving that is assigned to the drive's login, that its
        heartbeat lists and that no drive terminal holds is a return that stopped halfway: it stays in the heartbeat
        and starts again once ask is removed.
        Issues go to the member with the most weekly usage to spare. The drive starts ex-deps and the issues its
        own heartbeat lists whatever is left. Every other issue that can start is dealt out in number order: the
        member with the most spare takes as many as its free slots, then the next one, equal spares by login. A
        member's spare is (100 - keep - the percent of the 7-day window used) divided by the hours from its reading
        to the window's reset, at least 1, in percent per hour. The members are this drive and every other one
        whose heartbeat is not silent and shows a free slot. Each drive writes the percent used, the reset, its
        keep and the time it read them into its heartbeat, and every drive computes the spare from them.
        It reads the usage in every tick that could start something, except while it is held and its last reading is
        younger than ${READING_FRESH_MS / 60_000} minutes, and while ex-deps runs on any machine also when the
        reading is missing or older than ${READING_FRESH_MS / 60_000} minutes, with a free slot and no held time ahead. While another
        member's reading is missing or older than ${READING_FRESH_MS / 60_000} minutes, nothing is dealt. An issue this drive first
        left ${PASSED_LIMIT_MS / 60_000} minutes ago or more starts here whatever the order or the readings say.
        {"status":"going","runs","started","left","closed","returned","superseded","going","dashboard"}: a terminal
        still works, or a run started now.
        {"status":"waiting","runs","left","closed","returned","superseded","dashboard"}: nothing of this drive
        works, it had room and started nothing, and it left an issue to another member.
        {"status":"held","runs","keep","reason":"usage"|"unread","until","fiveHour"?,"sevenDay"?,"closed",
        "returned","superseded","going","dashboard"}: something could start, but room.sh check --keep <keep>
        said wait, so nothing started; runs going go on. reason, keep, fiveHour and sevenDay are room.sh's, the
        windows only with usage, each {"usedPercent","resetsAt"}, and fiveHour null on a plan with no 5-hour
        limit. until is room.sh's time to look again, in ISO 8601 with this machine's offset. The drive terminal's
        label ${HELD_LABEL} keeps the line as JSON with readAt, the time of the reading. While until is ahead, a
        tick reads the usage again only once readAt is ${READING_FRESH_MS / 60_000} minutes old, and reports the kept line until
        then. Every tick that is not held removes the label.
        {"status":"idle","runs","started":[],"closed","returned","superseded","dashboard","digest"}: nothing
        works and nothing can start.
        started:    [{"kind":"workflow"|"pj-auto"|"deps","issue","url","terminal","session"}]
        left:       [{"issue","url","why":"order","to"} | {"issue","url","why":"reading","of":[<login>...]}], the
                    issues this drive left: to is the member the order gives it to, of the members whose reading
                    is missing or old
        closed:     [{"kind","issue","url","terminal"}], the runs that finished, killed and removed
        returned:   [{"kind","issue","url","terminal","outcome":"asks"|"error"|"ended"|"exited"}], the runs
                    that stopped, returned on their issue, killed and removed
        superseded: [{"kind","issue","url","terminal"}], the runs whose issue or lock another login holds now,
                    whose plain issue a person took and labelled doing, or whose issue another login announced it
                    takes from this one, killed and removed. A run whose tab was closed is listed here too when its
                    give-back met such an announcement or a person's take, and a run that stopped also when its
                    issue was lost or closed before its return: the drive takes its login off when it is still there,
                    unless a person took the issue. Nothing else is written to GitHub for them, but driving comes
                    off an issue a person took. An ex-deps superseded this way
                    clears the drive's ${STALE_LABEL} label, so a later tick starts ex-deps again
        going:      [{"kind","issue","url","terminal","status":"working"|"idle"|"none"}]
        dashboard:  {"number","url"}
        same:       true when the report states what the last report printed stated, the status, left, the
                    held reason, keep and the until of usage, or the digest without since. Its sha256 lives in
                    the drive terminal's label ${SHOWN_LABEL}, which tick and wait write on every report they print
        digest:     {"since","merged":[{"number","title","url","closes","decisions"}],
                    "decisions":[{"number","title","url"}],"waits":[...]}. since: 24 hours ago. merged: the
                    pull requests merged into the default branch since then, with the issues each closes and
                    the titles of its ## Run decisions section, [] without one. decisions: the open issues
                    labelled decision created since then. waits, each with why:
                    unjudged  {"issues"}, issues of the set still stale after the last ex-deps, left out of the
                              pick. ex-deps starts again for them once the stale set changes (the sha256 kept
                              in the drive's ${STALE_LABEL} label) or once an ex-deps that lost its lock was
                              killed
                    hold      {"url","blocks"}, an open ask, decision or excluded issue and the issues it holds
                              back
                    project   {"url","next":"user"|"stop","reason","issues"}, a parent free to start whose
                              project.sh --next --express names no step for ex-pj-auto, or stops with reason
                    taken     {"url","prs"}, an issue no drive terminal holds and no heartbeat lists: a plain one
                              labelled doing and unassigned, or a plain issue or a parent assigned to the
                              drive's login, by hand or as a claim cut short leaves it. Or a plain
                              issue or a parent that another heartbeat announces, taken from this login or
                              assigned to nobody
                    cleanup   {"target","url"}, a merged target cleanup.sh list still holds
wait    Runs the round tick runs every ${POLL_SECONDS} seconds, and also when a run or ex-deps terminal of this clone
        ended a turn, blocked, erred or exited, or the until of ${HELD_LABEL} came, at once when it is already
        past. It waits as the drive, and looks again every ${WAIT_TURN_SECONDS} seconds while no run of the drive lives.
        It prints the round's report, with "same", after news or the held time of reason usage, and otherwise,
        after ${POLL_SECONDS} seconds or the retry time of reason unread, only when the report has an entry in started,
        closed, returned or superseded, or "same" would be false.
        {"status":"woke"}: someone typed into the drive. No round ran.
        {"status":"quiet"}: ${WAIT_CEILING_SECONDS} seconds passed and every round's report was the same as the
        last one printed.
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

type Listed = {
  readonly address: string;
  readonly agent?: string | null;
  readonly state?: string;
};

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
      ...(asked.keep === null ? [] : [`${KEEP_LABEL}=${asked.keep}`, `${HELD_LABEL}=`]),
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
      mac: macSleep(),
    });
  }
  const dead = drives[0];
  if (dead !== undefined) {
    core(["kill", dead.address]);
  }
  for (const ended of [
    ...listed([`${ROLE_LABEL}=run`, `${CLONE_LABEL}=${main}`], true),
    ...listed([`${ROLE_LABEL}=deps`, `${CLONE_LABEL}=${main}`], true),
  ].filter((found) => found.state !== "live")) {
    core(["rm", ended.address]);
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
    mac: macSleep(),
  });
};

type EndNode = {
  readonly number: number;
  readonly url: string;
  readonly state: string;
  readonly closedAt: string | null;
  readonly assignees: { readonly nodes: readonly { readonly login: string }[] };
  readonly labels: { readonly nodes: readonly { readonly name: string }[] };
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
      `i${n}: issue(number: ${n}) { number url state closedAt assignees(first: 20) { nodes { login } } labels(first: 100) { nodes { name } } closedByPullRequestsReferences(first: 20, includeClosedPrs: true) { nodes { url isDraft state } } }`,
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
                assignees: node.assignees.nodes.map((assignee) => assignee.login),
                labels: node.labels.nodes.map((label) => label.name),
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

const mergedSince = (branch: string, since: string): readonly Merged[] =>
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

const decisionsSince = (since: string): readonly Decision[] =>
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
  ) as readonly Decision[];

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

const weeklyOf = (sevenDay: WindowLine, keep: number, readAtMs: number): Weekly => ({
  usedPercent: sevenDay.usedPercent,
  resetsAtMs: Date.parse(sevenDay.resetsAt),
  keep,
  readAtMs,
});

const gh = (args: readonly string[]): string => runOk(["gh", ...args]);

const lines = <T>(text: string, what: string): readonly T[] =>
  text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => parsed(line, what) as T);

const labelEnsured = (name: string, color: string, description: string): void => {
  const result = run([
    "gh",
    "label",
    "create",
    name,
    "--color",
    color,
    "--description",
    description,
  ]);
  if (result.code !== 0 && !result.stderr.includes("already exists")) {
    throw new Failure(`cannot create the label ${name}: ${result.stderr.trim()}`);
  }
};

const DASHBOARD_TITLE = "ex-drive dashboard";

const DASHBOARD_DESCRIPTION = "Live status dashboard and lock coordination for ex-drive.";

const ASK_DESCRIPTION =
  "A decision only you can make. The issues it blocks wait until you close it.";

type Dashboard = { readonly number: number; readonly url: string; readonly body: string };

const dashboardNumbers = (full: string, state: "open" | "closed"): readonly number[] =>
  lines<number>(
    gh([
      "api",
      "--paginate",
      `repos/${full}/issues?labels=${DASHBOARD_LABEL}&state=${state}&per_page=100`,
      "--jq",
      ".[] | select(.pull_request == null) | .number",
    ]),
    "gh api issues",
  );

const keptDashboard = (full: string): KeptDashboard => {
  const open = dashboardNumbers(full, "open");
  const found = resolveDashboard(open, open.length > 0 ? [] : dashboardNumbers(full, "closed"));
  if ("keep" in found) {
    return found;
  }
  if (found.action === "reopen") {
    gh(["issue", "reopen", String(found.number)]);
    return { keep: found.number, close: [] };
  }
  labelEnsured(DASHBOARD_LABEL, "C5DEF5", DASHBOARD_DESCRIPTION);
  const created = filed(
    gh([
      "issue",
      "create",
      "--title",
      DASHBOARD_TITLE,
      "--label",
      DASHBOARD_LABEL,
      "--body",
      renderDashboardBody({ working: [], waits: [], merged: [] }),
    ]),
  );
  return lowestKept(created.number, dashboardNumbers(full, "open"));
};

const dashboardOf = (full: string): Dashboard => {
  const kept = keptDashboard(full);
  for (const n of kept.close) {
    gh([
      "issue",
      "close",
      String(n),
      "--reason",
      "not planned",
      "--comment",
      `**[ex-drive]** Closed as a duplicate of #${kept.keep}.`,
    ]);
  }
  return parsed(
    gh(["issue", "view", String(kept.keep), "--json", "number,url,body"]),
    "gh issue view",
  ) as Dashboard;
};

type RawComment = {
  readonly id: number;
  readonly login: string;
  readonly body: string;
  readonly created_at: string;
  readonly updated_at: string;
};

const commentsOf = (full: string, n: number): readonly DashboardComment[] =>
  lines<RawComment>(
    gh([
      "api",
      "--paginate",
      `repos/${full}/issues/${n}/comments`,
      "--jq",
      ".[] | {id, login: .user.login, body, created_at, updated_at}",
    ]),
    "gh api comments",
  ).map((c) => ({
    id: c.id,
    login: c.login,
    body: c.body,
    createdAtMs: Date.parse(c.created_at),
    updatedAtMs: Date.parse(c.updated_at),
  }));

const commentPosted = (full: string, n: number, body: string): number =>
  Number(
    gh(["api", `repos/${full}/issues/${n}/comments`, "-f", `body=${body}`, "--jq", ".id"]).trim(),
  );

const commentEdited = (full: string, id: number, body: string): void => {
  gh(["api", "-X", "PATCH", `repos/${full}/issues/comments/${id}`, "-f", `body=${body}`]);
};

const commentDeleted = (full: string, id: number): void => {
  gh(["api", "-X", "DELETE", `repos/${full}/issues/comments/${id}`]);
};

const lockOf = (full: string, n: number, login: string, now: number): LockState =>
  lockStateOf(parseLockComments(commentsOf(full, n), now, LOCK_TTL_MS), login);

type OwnComment = { readonly id: number; readonly body: string };

const machineRefreshed = (full: string, n: number, login: string, now: number): OwnComment => {
  const updatedAtIso = new Date(now).toISOString();
  const [own, ...extra] = commentsOf(full, n)
    .filter(
      (comment) =>
        comment.body.startsWith(DRIVE_HEARTBEAT_PREFIX) && sameLogin(comment.login, login),
    )
    .toSorted((a, b) => a.id - b.id);
  for (const { id } of extra) {
    commentDeleted(full, id);
  }
  if (own === undefined) {
    const body = renderHeartbeat({
      login,
      runs: 0,
      free: 0,
      heldUntil: null,
      weekly: null,
      going: [],
      issues: [],
      passed: new Map(),
      updatedAtIso,
    });
    return { id: commentPosted(full, n, body), body };
  }
  const body = heartbeatAt(own.body, updatedAtIso, null);
  commentEdited(full, own.id, body);
  return { id: own.id, body };
};

const claimOf = (full: string, n: number): Claim => {
  const raw = parsed(gh(["api", `repos/${full}/issues/${n}`]), "gh api issue") as {
    readonly state: string;
    readonly labels: readonly { readonly name: string }[];
    readonly assignees: readonly { readonly login: string }[];
  };
  const assignees = raw.assignees.map((assignee) => assignee.login);
  const events: readonly TimelineAssignEvent[] =
    assignees.length > 1
      ? lines<{ readonly id: number; readonly created_at: string; readonly login: string }>(
          gh([
            "api",
            "--paginate",
            `repos/${full}/issues/${n}/timeline`,
            "--jq",
            '.[] | select(.event == "assigned") | {id, created_at, login: .assignee.login}',
          ]),
          "gh api timeline",
        ).map((event) => ({
          id: event.id,
          createdAtMs: Date.parse(event.created_at),
          assignee: event.login,
        }))
      : [];
  return {
    open: raw.state === "open",
    labels: raw.labels.map((label) => label.name),
    assignees,
    winner: claimWinner(assignees, events),
  };
};

const holds = (claim: Claim, login: string): boolean =>
  claim.open && sameLogin(claim.winner, login);

type Announcer = {
  readonly dashboard: number;
  readonly own: OwnComment;
  readonly now: number;
};

const heartbeatsAfter = (
  full: string,
  announcement: Announcement,
  { dashboard, own, now }: Announcer,
): readonly MachineHeartbeat[] => {
  commentEdited(full, own.id, heartbeatAt(own.body, new Date(now).toISOString(), announcement));
  return parseHeartbeats(commentsOf(full, dashboard), now, HEARTBEAT_STALE_MS);
};

const takeoverConfirmed = (
  full: string,
  login: string,
  issue: number,
  gone: readonly string[],
  announcer: Announcer,
): boolean => {
  const heartbeats = heartbeatsAfter(full, { kind: "taking-over", issue, from: gone }, announcer);
  const dead = deadTakeoverIssuesOf(heartbeats, login).get(issue);
  return gone.every((a) => dead?.has(a.toLowerCase()) === true);
};

const giveBackContested = (
  full: string,
  login: string,
  issue: number,
  announcer: Announcer,
): boolean =>
  contestedIssuesOf(heartbeatsAfter(full, { kind: "giving-back", issue }, announcer), login)
    .get(issue)
    ?.has(login.toLowerCase()) === true;

const claimed = (
  full: string,
  login: string,
  issue: Issue,
  dead: ReadonlySet<string> | undefined,
  announcer: Announcer,
): boolean => {
  const n = String(issue.number);
  const gone = issue.assignees.filter((a) => dead?.has(a.toLowerCase()) === true);
  if (gone.length > 0 && !takeoverConfirmed(full, login, issue.number, gone, announcer)) {
    return false;
  }
  if (byHand(issue.project, claimOf(full, issue.number).labels)) {
    return false;
  }
  if (gone.length > 0) {
    gh(["issue", "edit", n, "--remove-assignee", gone.join(",")]);
  }
  gh(["issue", "edit", n, "--add-assignee", login]);
  const claim = claimOf(full, issue.number);
  const step = claimStep(claim, login, issue.project);
  if (step === "undo") {
    gh(["issue", "edit", n, "--remove-assignee", login]);
  } else if (step === "start" && !claim.labels.includes("driving")) {
    labelEnsured("driving", ...LABELS.driving);
    gh(["issue", "edit", n, "--add-label", "driving"]);
  }
  return step === "start";
};

const claimReleased = (n: number, login: string): void => {
  gh(["issue", "edit", String(n), "--remove-assignee", login, "--remove-label", "driving"]);
};

const textAt = (path: string): string | null =>
  existsSync(path) ? readFileSync(path, "utf8") : null;

const dirsIn = (dir: string): readonly string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((found) => found.isDirectory())
        .map((found) => join(dir, found.name))
    : [];

const workdirOf = (main: string, n: number, sinceMs: number): string | null =>
  dirsIn(join(main, ".claude/worktrees"))
    .flatMap((worktree) => dirsIn(join(worktree, "work-reports")))
    .flatMap((dir) => {
      const path = join(dir, "run.json");
      if (!existsSync(path)) {
        return [];
      }
      const mtime = statSync(path).mtimeMs;
      const record = parseRecord(readFileSync(path, "utf8"));
      return mtime >= sinceMs && record !== null && (record.issue === n || record.parent === n)
        ? [{ dir, mtime }]
        : [];
    })
    .toSorted((a, b) => b.mtime - a.mtime)[0]?.dir ?? null;

const returnBody = (
  main: string,
  terminal: DriveTerminal & { readonly issue: number; readonly kind: "workflow" | "pj-auto" },
  outcome: ReturnOutcome,
  end: IssueEnd | undefined,
): string => {
  const screen = coreResult<{ readonly text: string }>(["read", terminal.terminal]);
  const workdir = workdirOf(main, terminal.issue, terminal.createdMs);
  const report = workdir === null ? null : `work-reports/${basename(workdir)}`;
  const entry =
    report === null
      ? undefined
      : parseImpossibleFile(textAt(join(main, IMPOSSIBLE_FILE)) ?? "").find(
          (found) => found.report === report,
        );
  return renderReturnComment(
    returnContextOf(outcome, terminal.kind, {
      prs: end?.prs ?? [],
      designMd: workdir === null ? null : textAt(join(workdir, "design.md")),
      notApproved: workdir === null ? null : textAt(join(workdir, "not-approved.md")),
      impossible: entry === undefined ? null : { reason: entry.reason, check: entry.check },
      screen: "error" in screen ? null : screen.ok.text,
    }),
  );
};

type Drive = { readonly own: CoreDetail; readonly main: string };

const selfOf = (subcommand: string): string => {
  const self = process.env["HC_TERMINAL_ID"];
  return self === undefined || self === ""
    ? stop("not-drive", `HC_TERMINAL_ID is not set: ${subcommand} runs only in the drive terminal`)
    : self;
};

const driveOf = (self: string, options: RunOptions = {}): Drive => {
  const own = core<CoreDetail>(["get", self], options);
  const main = own.labels?.[CLONE_LABEL];
  return roleOf(own) !== "drive" || main === undefined
    ? stop("not-drive", `terminal ${self} is not the drive terminal of a clone`)
    : { own, main };
};

const heldLineFrom = (
  room: RoomLine & { readonly status: "wait" },
  until: string,
  readAt: string,
): HeldLine =>
  room.reason === "usage"
    ? {
        reason: "usage",
        keep: room.keep,
        until,
        readAt,
        fiveHour: room.fiveHour,
        sevenDay: room.sevenDay,
      }
    : { reason: "unread", keep: room.keep, until, readAt };

const tick = (self: string, { own, main }: Drive): Report => {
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
  const login = gh(["api", "user", "--jq", ".login"]).trim();
  const now = Date.now();
  const dashboard = dashboardOf(full);
  const machine = machineRefreshed(full, dashboard.number, login, now);
  const comments = commentsOf(full, dashboard.number);
  const lock = lockStateOf(parseLockComments(comments, now, LOCK_TTL_MS), login);
  for (const id of [...lock.expiredIds, ...lock.ownExtraIds]) {
    commentDeleted(full, id);
  }
  const heartbeats = parseHeartbeats(comments, now, HEARTBEAT_STALE_MS);
  const heartbeat = heartbeats.find((hb) => hb.commentId === machine.id);
  const contested = contestedIssuesOf(heartbeats, login);
  const github = readGithub(full, settings.excludeLabels);
  const terminals = listed([`${CLONE_LABEL}=${main}`], true)
    .filter((found) => found.address !== self)
    .flatMap((found) => driveTerminalOf(core<CoreDetail>(["get", found.address])) ?? []);
  const taken = github.issues
    .filter(
      (issue) =>
        issue.inSet &&
        (byHand(issue.project, issue.labels) ||
          contested.has(issue.number) ||
          assignedTo(issue.assignees, login)),
    )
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
    login,
    deadTakeoverIssues: deadTakeoverIssuesOf(heartbeats, login),
    ownHeartbeatIssues: ownHeartbeatIssuesOf(heartbeats, login),
    depsLockHolder: lock.holder,
    others: othersOf(heartbeats, login),
    passed: heartbeat?.passed ?? new Map(),
    contested,
  };
  const nexts = new Map(
    [...new Set([...parentsToRead(state), ...dashboardParentsToRead(state)])].map(
      (n) => [n, readNext(n, main)] as const,
    ),
  );
  const planned = plan(state, nexts);
  const urlOf = (issue: number | null): string | null =>
    issue === null ? null : (ends.get(issue)?.url ?? null);
  const listing = (terminal: DriveTerminal): Listing => ({
    kind: terminal.kind,
    issue: terminal.issue,
    url: urlOf(terminal.issue),
    terminal: terminal.terminal,
  });
  const removed = (terminal: DriveTerminal): void => {
    if (terminal.live) {
      core(["kill", terminal.terminal]);
    }
    core(["rm", terminal.terminal]);
  };
  const announcer: Announcer = { dashboard: dashboard.number, own: machine, now };
  const contestedNow: number[] = [];
  const closed: Listing[] = [];
  const superseded: Listing[] = [];
  const returned: Returned[] = [];
  let askEnsured = github.askExists;
  for (const n of planned.round.takenByHand) {
    gh(["issue", "edit", String(n), "--remove-label", "driving"]);
  }
  for (const { terminal, outcome } of planned.round.judged) {
    const n = terminal.issue;
    if (outcome === "going") {
      continue;
    }
    if (outcome === "finished") {
      removed(terminal);
      closed.push(listing(terminal));
    } else if (outcome === "superseded") {
      removed(terminal);
      superseded.push(listing(terminal));
      if (terminal.kind === "deps") {
        core(["label", self, `${STALE_LABEL}=`]);
      }
    } else if (outcome === "released") {
      core(["rm", terminal.terminal]);
      if (n !== null) {
        if (giveBackContested(full, login, n, announcer)) {
          superseded.push(listing(terminal));
          contestedNow.push(n);
        } else {
          const claim = claimOf(full, n);
          if (byHand(terminal.kind === "pj-auto", claim.labels)) {
            superseded.push(listing(terminal));
          } else if (holds(claim, login)) {
            claimReleased(n, login);
          }
        }
      }
    } else if (n === null || terminal.kind === "deps") {
      removed(terminal);
      closed.push(listing(terminal));
    } else {
      const body = returnBody(
        main,
        { ...terminal, issue: n, kind: terminal.kind },
        outcome,
        ends.get(n),
      );
      if (giveBackContested(full, login, n, announcer)) {
        removed(terminal);
        superseded.push(listing(terminal));
        contestedNow.push(n);
        continue;
      }
      const claim = claimOf(full, n);
      const person = byHand(terminal.kind === "pj-auto", claim.labels);
      if (person || !holds(claim, login)) {
        if (!person && assignedTo(claim.assignees, login)) {
          gh(["issue", "edit", String(n), "--remove-assignee", login]);
        }
        removed(terminal);
        superseded.push(listing(terminal));
        continue;
      }
      if (!askEnsured) {
        labelEnsured("ask", "d93f0b", ASK_DESCRIPTION);
        askEnsured = true;
      }
      commentPosted(full, n, body);
      gh(["issue", "edit", String(n), "--add-label", "ask"]);
      claimReleased(n, login);
      removed(terminal);
      returned.push({ ...listing(terminal), outcome });
    }
  }
  const goingJudged = planned.round.judged.filter((j) => j.outcome === "going");
  const going = goingJudged.map(({ terminal }): Going => ({
    ...listing(terminal),
    status: terminal.status ?? "none",
  }));
  const keptWeekly = heartbeat?.weekly ?? null;
  const keptHeldUntil =
    heartbeat !== undefined && heartbeat.heldUntil !== null && Date.parse(heartbeat.heldUntil) > now
      ? heartbeat.heldUntil
      : null;
  const canStart = planned.starts.length > 0 || planned.shared.length > 0;
  const labelHeld = heldLineOf(own);
  const keptHeld =
    labelHeld !== null &&
    Date.parse(labelHeld.until) > now &&
    now - Date.parse(labelHeld.readAt) < READING_FRESH_MS
      ? labelHeld
      : null;
  const reads = canStart
    ? keptHeld === null
    : needsReading(planned.round.free, planned.round.deps, keptWeekly, keptHeldUntil, now);
  const room = reads ? roomCheck(keepLabelOf(own)) : null;
  const readAtMs = Date.now();
  const weekly =
    room !== null && "sevenDay" in room ? weeklyOf(room.sevenDay, room.keep, readAtMs) : keptWeekly;
  const waitUntil =
    room !== null && room.status === "wait"
      ? localIsoOf(Date.parse(room.until), -new Date(Date.parse(room.until)).getTimezoneOffset())
      : null;
  const held: HeldLine | null = !canStart
    ? null
    : room === null
      ? keptHeld
      : room.status === "wait" && waitUntil !== null
        ? heldLineFrom(room, waitUntil, new Date(readAtMs).toISOString())
        : null;
  const deal: Deal =
    room !== null && room.status === "room"
      ? dealt(
          planned.shared,
          {
            login,
            free: planned.round.free - planned.starts.length,
            weekly: weeklyOf(room.sevenDay, room.keep, readAtMs),
          },
          state.others,
          planned.passed,
          now,
        )
      : { starts: [], left: [], passed: planned.passed };
  const lockBody = renderLockBody(login, new Date(now).toISOString());
  let lockNow = lock;
  const started: Started[] = [];
  if (held !== null) {
    if (held !== keptHeld) {
      core(["label", self, `${HELD_LABEL}=${JSON.stringify(held)}`]);
    }
  } else {
    if (own.labels?.[HELD_LABEL] !== undefined) {
      core(["label", self, `${HELD_LABEL}=`]);
    }
    for (const s of [...planned.starts, ...deal.starts]) {
      if (s.kind === "deps") {
        const posted = commentPosted(full, dashboard.number, lockBody);
        lockNow = lockOf(full, dashboard.number, login, now);
        if (!sameLogin(lockNow.holder, login)) {
          commentDeleted(full, posted);
          continue;
        }
        for (const id of lockNow.ownExtraIds) {
          commentDeleted(full, id);
        }
        core(["label", self, `${STALE_LABEL}=${planned.staleHash}`]);
      } else {
        const issue = github.issues.find((found) => found.number === s.issue);
        if (
          issue === undefined ||
          !claimed(full, login, issue, state.deadTakeoverIssues.get(s.issue), announcer)
        ) {
          continue;
        }
      }
      started.push({
        ...s,
        terminal: core<{ readonly address: string }>(childRun(main, space, s)).address,
        session: remoteName(space.name, topicOf(s)),
      });
    }
  }
  const since = new Date(now - MERGED_WINDOW_MS).toISOString();
  const lockedByOther = lockNow.holder !== null && !sameLogin(lockNow.holder, login);
  const merged = lockedByOther && !planned.idle ? [] : mergedSince(origin.branch, since);
  if (!lockedByOther) {
    const body = renderDashboardBody(
      snapshotOf(
        github.issues.filter((issue) => !issue.dashboard),
        dashboardWaitsOf(state, nexts),
        merged.map((pr) => ({ number: pr.number, title: pr.title, url: pr.url })),
      ),
    );
    const edited = (): void => {
      gh(["api", "-X", "PATCH", `repos/${full}/issues/${dashboard.number}`, "-f", `body=${body}`]);
    };
    if (lockNow.holder !== null && lockNow.holderCommentId !== null) {
      if (body !== dashboard.body) {
        edited();
      }
      const depsGoing = goingJudged.filter((j) => j.terminal.kind === "deps");
      if (depsGoing.some((j) => j.terminal.status === "working")) {
        commentEdited(full, lockNow.holderCommentId, lockBody);
      } else if (depsGoing.length === 0 && !started.some((s) => s.kind === "deps")) {
        commentDeleted(full, lockNow.holderCommentId);
      }
    } else if (body !== dashboard.body) {
      const posted = commentPosted(full, dashboard.number, lockBody);
      if (sameLogin(lockOf(full, dashboard.number, login, now).holder, login)) {
        edited();
      }
      commentDeleted(full, posted);
    }
  }
  const startedRuns = started.filter((s) => s.kind !== "deps");
  const holding = [...going, ...started];
  const heartbeatBody = renderHeartbeat({
    login,
    runs,
    free: Math.max(0, planned.round.free - startedRuns.length),
    heldUntil: room === null ? (keptHeld?.until ?? keptHeldUntil) : waitUntil,
    weekly,
    passed: deal.passed,
    going: holding.map((t) => ({ kind: t.kind, issue: t.issue, url: t.url })),
    issues: [
      ...new Set([
        ...holding.flatMap((t) => (t.issue === null ? [] : [t.issue])),
        ...planned.round.ownOrphans,
        ...planned.round.yielding,
        ...planned.round.returning,
        ...contestedNow,
      ]),
    ].toSorted((a, b) => a - b),
    updatedAtIso: new Date(now).toISOString(),
  });
  commentEdited(full, machine.id, heartbeatBody);
  const shown = { number: dashboard.number, url: dashboard.url };
  if (held !== null) {
    return {
      status: "held",
      runs,
      keep: held.keep,
      ...(held.reason === "usage"
        ? {
            reason: held.reason,
            until: held.until,
            fiveHour: held.fiveHour,
            sevenDay: held.sevenDay,
          }
        : { reason: held.reason, until: held.until }),
      closed,
      returned,
      superseded,
      going,
      dashboard: shown,
    };
  }
  if (going.length === 0 && started.length === 0 && deal.left.length > 0) {
    return {
      status: "waiting",
      runs,
      left: deal.left,
      closed,
      returned,
      superseded,
      dashboard: shown,
    };
  }
  if (!planned.idle) {
    return {
      status: "going",
      runs,
      started,
      left: deal.left,
      closed,
      returned,
      superseded,
      going,
      dashboard: shown,
    };
  }
  return {
    status: "idle",
    runs,
    started: [],
    closed,
    returned,
    superseded,
    dashboard: shown,
    digest: {
      since,
      merged,
      decisions: decisionsSince(since),
      waits: [...waitsOf(state, nexts), ...cleanupWaits(cleanupTargets(main))],
    },
  };
};

const shownLine = (self: string, own: CoreDetail, report: Report): string => {
  const key = reportKeyOf(report);
  const same = own.labels?.[SHOWN_LABEL] === key;
  if (!same) {
    core(["label", self, `${SHOWN_LABEL}=${key}`]);
  }
  return statusLine({ ...report, same });
};

const tickOnce = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("tick takes no argument");
  }
  const self = selfOf("tick");
  const drive = driveOf(self);
  return shownLine(self, drive.own, tick(self, drive));
};

const waitOn = (self: string, seconds: number): HcAnswer => {
  const result = coreResult<{ readonly reason: string; readonly children: readonly unknown[] }>(
    ["wait", "--children", "any", self, "--timeout", String(seconds)],
    asTerminal(self),
  );
  if ("error" in result) {
    return stop("herdr", result.error.message);
  }
  if (result.ok.reason === "timeout") {
    return "timeout";
  }
  if (result.ok.reason === "message") {
    return "message";
  }
  return result.ok.children.length > 0 ? "news" : "empty";
};

const nobody: RunOptions = {
  env: Object.fromEntries(
    Object.entries(process.env).flatMap(([key, value]) =>
      key === "HC_TERMINAL_ID" || value === undefined ? [] : [[key, value]],
    ),
  ),
};

type Look = { readonly by: WokeBy; readonly answers: readonly WaitAnswer[] };

const look = (self: string, own: CoreDetail): Look => {
  const began = Date.now();
  const held = heldLineOf(own);
  const heldIn = held === null ? null : Date.parse(held.until) - began;
  const answers: WaitAnswer[] = [];
  for (;;) {
    const step = waitStep(answers, Date.now() - began, heldIn);
    if (step.status === "woke") {
      return { by: step.by, answers };
    }
    if (step.status === "pause") {
      pause(step.seconds * 1000);
      answers.push({ seconds: step.seconds, answer: "paused" });
    } else {
      answers.push({ seconds: step.seconds, answer: waitOn(self, step.seconds) });
    }
  }
};

const wait = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("wait takes no argument");
  }
  const self = selfOf("wait");
  const began = Date.now();
  let spent: readonly WaitAnswer[] = [];
  while (lookFits(spent, Date.now() - began)) {
    const { own } = driveOf(self, nobody);
    const { by, answers } = look(self, own);
    spent = [...spent, ...answers];
    if (by === "message") {
      return statusLine({ status: "woke" });
    }
    const told = by === "news" || (by === "held" && heldLineOf(own)?.reason === "usage");
    const drive = driveOf(self);
    const report = tick(self, drive);
    if (told || hasEvents(report) || reportKeyOf(report) !== drive.own.labels?.[SHOWN_LABEL]) {
      return shownLine(self, drive.own, report);
    }
  }
  return statusLine({ status: "quiet" });
};

const main = (argv: readonly string[]): string => {
  const [command, ...rest] = argv;
  switch (command) {
    case "start":
      return start(rest);
    case "tick":
      return tickOnce(rest);
    case "wait":
      return wait(rest);
    default:
      throw new UsageError(command === undefined ? "" : `unknown subcommand: ${command}`);
  }
};

entry(import.meta.url, "drive", USAGE, main);
