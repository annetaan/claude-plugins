import { randomUUID } from "node:crypto";
import { closeSync, constants, existsSync, openSync, readSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { isatty } from "node:tty";
import { mainWorktree } from "../../../scripts/clone.ts";
import {
  environment,
  run,
  runOk,
  saidBy,
  type RunOptions,
  type RunResult,
} from "../../../scripts/command.ts";
import {
  bodyEdited,
  commentDeleted,
  commentEdited,
  commentPosted,
  commentsOf,
  keptDashboard,
  labelEnsured,
  lowestOpenDashboard,
  type DashboardSpec,
} from "../../../scripts/dashboards.ts";
import { LABELS } from "../../../scripts/pure/labels.ts";
import {
  DEPS_DASHBOARD_LABEL,
  DRIVE_DASHBOARD_LABEL,
  QUEUE_DASHBOARD_LABEL,
  originDefault,
  readGithub,
  repo,
  type Issue,
} from "../../../scripts/open-issues.ts";
import { installedSkills } from "../../../scripts/installed-skills.ts";
import { settingsAt } from "../../../scripts/drive-settings.ts";
import {
  installedCopy,
  ownVersion,
  updated,
  type Installed,
} from "../../../scripts/plugin-copy.ts";
import { macSleep } from "../../../scripts/pmset.ts";
import { pause } from "../../../scripts/clock.ts";
import { DRIVE_HEARTBEAT_PREFIX, DRIVE_MARKER } from "../../../scripts/pure/drive-comments.ts";
import {
  depsLockOf,
  lastRunOf,
  triesOf,
  type DepsLock,
} from "../../../scripts/pure/deps-dashboard.ts";
import { ROLE_LABEL, roleOf, type CoreDetail } from "./pure/drive-terminal.ts";
import { field, isObject, parseJson } from "../../../scripts/pure/json.ts";
import {
  problemsOf,
  SETTINGS_PATH,
  type SkillEntry,
} from "../../../scripts/pure/drive-settings.ts";
import {
  KEEP_DEFAULT,
  keepOf,
  type RoomLine,
  type WindowLine,
} from "../../../scripts/pure/room.ts";
import { countOf } from "../../../scripts/pure/text.ts";
import { versionOf, versionText, type PluginVersion } from "../../../scripts/pure/version.ts";
import { ended, entry, Failure, statusLine, stop, UsageError } from "../../../scripts/status.ts";
import {
  childRun,
  CLONE_LABEL,
  DEFAULT_RUNS,
  DRIVE_AGENT,
  DRIVE_TAB,
  driveLabels,
  driveTerminalOf,
  HELD_LABEL,
  heldLineOf,
  KEEP_LABEL,
  keepLabelOf,
  localIsoOf,
  loopArgv,
  POLL_SECONDS,
  remoteName,
  RUNS_LABEL,
  SHOWN_LABEL,
  shownOf,
  spaceOf,
  topicOf,
  FAILING_LABEL,
  FAILING_LIMIT_MS,
  failingOf,
  failingStep,
  DEPS_STARTS_LABEL,
  depsStartsLine,
  depsStartsOf,
  movesLine,
  movesOf,
  MOVES_LABEL,
  PLUGIN_LABEL,
  STOP_LABEL,
  stopStateOf,
  UNSTARTED_LABEL,
  unstartedLine,
  unstartedOf,
  WINDOW_SILENT,
  windowSilent,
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
  holds,
  sameLogin,
  unchangedSince,
  type Claim,
  type ClaimAction,
  type ClaimAt,
  type ClaimEnd,
  type ClaimNext,
  type Move,
  type TimelineAssignEvent,
} from "./pure/claim.ts";
import {
  contestedIssuesOf,
  heartbeatAt,
  HEARTBEAT_STALE_MS,
  machinesOf,
  MERGED_WINDOW_MS,
  othersOf,
  parseHeartbeats,
  renderDashboardBody,
  renderHeartbeat,
  runElsewhereOf,
  silentMachinesOf,
  skillWaitsOf,
  snapshotOf,
  takeable,
  waitsForOf,
  type Announcement,
  type MachineHeartbeat,
  type Stop,
} from "./pure/dashboard.ts";
import { dealt, needsReading, READING_FRESH_MS, type Deal, type Weekly } from "./pure/deal.ts";
import {
  candidatesOf,
  comeFailed,
  isAbove,
  newestKnown,
  seenIn,
  stepOf,
  whyOf,
  type Copy,
  type Labelled,
  type Moves,
  type Step,
} from "./pure/move.ts";
import {
  candidatesOf as startableIssuesOf,
  cutAtOf,
  holdingOf,
  holdWaits,
  plan,
  readinessOf,
  roundOf,
  runWaitsOf,
  sharedCandidatesOf,
  sharedRoundOf,
  startWaitOf,
  stillUnstarted,
  depsStartCounted,
  waitsOf,
  withStarted,
  type AmbiguousIssue,
  type IssueEnd,
  type TickState,
} from "./pure/pick.ts";
import {
  queueChanges,
  queueOf,
  queueRowsOf,
  readyComment,
  readySinceOf,
  renderQueueBody,
} from "./pure/queue.ts";
import {
  giveBackStep,
  wayOf,
  type ClosingAction,
  type GiveBackAction,
  type GiveBackAt,
  type GiveBackEnd,
  type GiveBackKind,
  type GiveBackNext,
  type Run,
} from "./pure/give-back.ts";
import { askOfLostReturn, type LabelEvent } from "./pure/label-repair.ts";
import { letGoOf, letGoStep } from "./pure/let-go.ts";
import { loopStep } from "./pure/loop.ts";
import { renderAmbiguousComment, resolveSkill } from "./pure/skills.ts";
import { takenFrom } from "./pure/standing.ts";
import { addLetGo, cleanLetGo, dropLetGo, readLetGo } from "./let-go.ts";
import {
  renderReturnComment,
  returnContextOf,
  returnedSince,
  returnSourcesOf,
  stopCommentOf,
} from "./pure/return-comment.ts";
import {
  hasEvents,
  localTimeOf,
  reportKeyOf,
  reportText,
  startText,
  STOP_MEANINGS,
  stopMessage,
  stopText,
  type Digest,
  type FailedItem,
  type FailedStep,
  type FailingReport,
  type Going,
  type GoodReport,
  type LetGoNews,
  type Listing,
  type Merged,
  type Report,
  type Returned,
  type RoundEvents,
  type Started,
  type StopReason,
  type Subcommand,
  type Telling,
  type Versions,
} from "./pure/report.ts";

const UP_LIMIT_MS = 60_000;

const USAGE = `usage: drive.sh start [runs=<n>] [keep=<n>]   open the drive of this clone in the tab ${DRIVE_TAB} of this Herdr.app space
       drive.sh stop                          ask the drive of this clone to end once its runs are done, from any session of the clone
       drive.sh serve                         run rounds until the drive has something to say, run only in the drive's own terminal
       drive.sh loop                          be the drive: the program of its tab, which start opens
       drive.sh up                            say that this copy of the plugin comes up in the drive's terminal, run by the serve of an older copy

Each but loop prints one JSON object and exits 0. Exit 1 is a usage error, or with start, stop, up or loop an
unexpected failure, with "drive: <message>" on stderr. Every object of start, stop and serve but {"status":"stop"} is
{"status","report"}: report is the finished report in English lines, empty when there is nothing to say. Text from
GitHub or from another tool stands in it as a JSON string literal. The statuses of start, stop and serve stand under
each.

start   Opens the drive in a new tab, a plain process that runs loop. The two arguments come in any order, each at most
        once. A run starts the skill that skills in the front matter of ${SETTINGS_PATH} maps its issue's
        labels to. Without that file or that list, or with one that cannot be read, start stops with settings, also
        while a live drive runs.
        runs=<n>  how many runs go at once. Without it drive-runs, a whole number from 1 in the front matter of
                  ${SETTINGS_PATH} on origin's default branch, and ${DEFAULT_RUNS} without that line. A drive-runs
                  that cannot be read stops with settings, with runs=<n> too, unless a live drive runs.
        keep=<n>  the whole percent, 0 to 100, of the 7-day usage window left unused, ${KEEP_DEFAULT} without it.
        "started"     the drive runs in a new tab.
        "restarted"   the same, after a drive of this clone whose program had ended was removed.
        "running"     a live drive of this clone runs. The arguments given are set on it, and a stop asked of it is
                      taken back. A drive that waits after a stop is made to look again.
stop    Takes no argument and needs neither Herdr.app nor GitHub nor the settings.
        "none"        no live drive of this clone runs, and nothing was written.
        "stopping"    the live drive is asked to stop now, or was already. One that waits after a stop is made
                      to look again.
serve   Takes no argument. It has no time limit: it returns once there is something to say, and with an empty report
        when a run's news or the end of a hold brought nothing to say or the drive moves to a newer version next.
        While nothing was told since the drive opened or last stopped, it runs a round at once and tells it in full.
        "going"       a run or deps works, or a run started now.
        "waiting"     nothing works, and an issue was left to another member.
        "held"        something could start, but the usage has no room.
        "stopping"    the drive was asked to stop and waits for what still goes.
        "idle"        nothing works and nothing can start. The report carries the digest. It is also the status when a
                      stop was taken back during the last round, with the events of that round alone.
        "failing"     the round failed, and the next call tries again. The report is empty when the serve of a newer
                      version printed no JSON object.
up      {"status":"up","version"}: this copy runs in the terminal of a drive, with this plugin version. It takes no
        argument, changes nothing and prints no stop: anywhere else, and in a drive opened as a session, it exits 1. The
        serve of an older version gives it ${UP_LIMIT_MS / 1000} seconds to answer.
loop    Takes no argument and prints text, each report and message of serve under the local time. It calls serve again
        and again: at once after a report, and after ${POLL_SECONDS / 60} minutes when serve printed no JSON object. It ends with exit 0
        on the stops stopped and not-drive. On any other stop it waits for a line, typed in the tab or sent by start or
        stop, and then calls serve again. The end of input ends it. herdr-core shows it as the agent ${DRIVE_AGENT},
        working, or error while it waits for a line. A git or ssh that wants a login fails and asks nothing in the tab.
        Outside a herdr-core terminal it prints the stop not-drive as JSON.
Between versions: a loop keeps the code it was opened with, and its serve starts the one of a newer version. So every
later version keeps these as they are: the subcommands serve and up with no argument, one JSON object on stdout with
status and report or message, the reasons stopped and not-drive of a stop, and the labels ${CLONE_LABEL},
${RUNS_LABEL}, ${KEEP_LABEL}, ${PLUGIN_LABEL} and
${STOP_LABEL} of the drive's terminal.
Stops: {"status":"stop","reason","message"}, message saying what the stop means and what to do, with reason
${Object.entries(STOP_MEANINGS)
  .map(([reason, meaning]) => `  ${reason.padEnd(13)} ${meaning}`)
  .join("\n")}
`;

class Halt extends Error {
  readonly reason: StopReason;
  readonly detail: string;
  readonly events: string;

  constructor(reason: StopReason, detail: string, events = "") {
    super(detail);
    this.reason = reason;
    this.detail = detail;
    this.events = events;
  }
}

const halt = (reason: StopReason, detail: string): never => {
  throw new Halt(reason, detail);
};

const parsed = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new Failure(`${what} did not print JSON: ${text.trim()}`);
  }
};

const answerOf = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return halt("herdr", `${what} did not print JSON: ${text.trim()}`);
  }
};

const appResult = <T>(
  args: readonly string[],
): { readonly ok: T } | { readonly failed: string } => {
  const result = run(["herdr-app", ...args]);
  if (result.code !== 0) {
    return {
      failed: result.stdout.trim() === "" ? result.stderr.trim() : result.stdout.trim(),
    };
  }
  return { ok: answerOf(result.stdout, `herdr-app ${args.join(" ")}`) as T };
};

const app = <T>(args: readonly string[]): T => {
  const result = appResult<T>(args);
  return "failed" in result ? halt("herdr", result.failed) : result.ok;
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
    const error = field(answerOf(result.stderr, what), "error") as CoreError | undefined;
    return error === undefined
      ? halt("herdr", `${what} failed: ${result.stderr.trim()}`)
      : { error };
  }
  return { ok: answerOf(result.stdout, what) as T };
};

const core = <T>(args: readonly [string, ...string[]], options: RunOptions = {}): T => {
  const result = coreResult<T>(args, options);
  return "error" in result ? halt("herdr", result.error.message) : result.ok;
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

type Spaces = { readonly spaces: readonly AppSpace[] };

const spaces = (): readonly AppSpace[] => app<Spaces>(["ls"]).spaces;

const plugin = resolve(import.meta.dirname, "../../..");

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const askedOf = (
  words: readonly string[],
): { readonly runs: number | null; readonly keep: number | null } => {
  const valuesOf = (name: string): readonly string[] =>
    words.flatMap((word) => (word.startsWith(`${name}=`) ? [word.slice(name.length + 1)] : []));
  const runs = valuesOf("runs").map((text) => countOf(text));
  const keep = valuesOf("keep").map((text) => keepOf(text));
  if (
    runs.length > 1 ||
    keep.length > 1 ||
    runs.length + keep.length !== words.length ||
    runs.includes(null) ||
    keep.includes(null)
  ) {
    throw new UsageError(
      "give runs=<n>, a whole number from 1, and keep=<n>, a whole percent from 0 to 100, each at most once",
    );
  }
  return { runs: runs[0] ?? null, keep: keep[0] ?? null };
};

const letGo = (main: string, terminal: DriveTerminal): void => {
  const entry = letGoOf(terminal);
  if (entry !== null) {
    addLetGo(main, entry);
  }
};

const driveTerminalsOf = (main: string): readonly Listed[] =>
  listed([`${ROLE_LABEL}=drive`, `${CLONE_LABEL}=${main}`], false);

const liveIn = (drives: readonly Listed[]): Listed | undefined =>
  drives.find(({ agent }) => agent === DRIVE_AGENT);

const SESSION_AGENT = "claude-code";

const refuseSession = (drives: readonly Listed[]): void => {
  if (drives.some(({ agent }) => agent === SESSION_AGENT)) {
    halt("session", "");
  }
};

const woken = ({ address, status }: CoreDetail): boolean => {
  if (status?.state !== "error") {
    return false;
  }
  core(["send", address, "look again"]);
  return true;
};

const childrenOf = (main: string, driveAddress: string): readonly DriveTerminal[] =>
  listed([`${CLONE_LABEL}=${main}`], true)
    .filter((found) => found.address !== driveAddress)
    .flatMap((found) => driveTerminalOf(core<CoreDetail>(["get", found.address])) ?? []);

const runningReport = (
  { address }: Listed,
  asked: ReturnType<typeof askedOf>,
  all: readonly AppSpace[],
): string | null => {
  const isDrive = (detail: CoreDetail): boolean => roleOf(detail) === "drive";
  const before = core<CoreDetail>(["get", address]);
  if (!isDrive(before)) {
    return null;
  }
  const tookBack = stopStateOf(before) === "asked";
  const relabels = [
    ...(asked.runs === null ? [] : [`${RUNS_LABEL}=${asked.runs}`]),
    ...(asked.keep === null ? [] : [`${KEEP_LABEL}=${asked.keep}`, `${HELD_LABEL}=`]),
    ...(tookBack ? [`${STOP_LABEL}=`] : []),
  ];
  if (relabels.length > 0) {
    core(["label", address, ...relabels]);
  }
  const detail = core<CoreDetail>(["get", address]);
  if (!isDrive(detail)) {
    core(["label", address, `${STOP_LABEL}=stopped`]);
    return null;
  }
  return startText(
    {
      status: "running",
      terminal: address,
      space: spaceOf(all, address)?.name ?? null,
      runs: countOf(detail.labels?.[RUNS_LABEL]) ?? DEFAULT_RUNS,
      keep: keepLabelOf(detail),
      tookBack,
      woken: woken(detail),
    },
    macSleep(),
  );
};

const driveSettingsAt = (main: string, ref: string) => {
  const { driveRuns, excludeLabels, settledFiles, skills } = settingsAt(main, ref);
  if ("problems" in excludeLabels || "problems" in settledFiles || "problems" in skills) {
    return halt("settings", problemsOf([excludeLabels, settledFiles, skills]).join("; "));
  }
  return {
    driveRuns,
    excludeLabels: excludeLabels.value,
    settledFiles: settledFiles.value,
    skills: skills.value,
  };
};

const start = (args: readonly string[]): string => {
  const asked = askedOf(args);
  const self = process.env["HC_TERMINAL_ID"];
  if (self === undefined || self === "") {
    return halt("not-in-herdr", "HC_TERMINAL_ID is not set");
  }
  const all = spaces();
  const space = spaceOf(all, self);
  if (space === undefined) {
    return halt("not-in-herdr", `terminal ${self} is in no space of Herdr.app`);
  }
  const main = mainWorktree();
  if (main === null) {
    return halt("not-a-clone", "");
  }
  const { driveRuns } = driveSettingsAt(main, originDefault(main).sha);
  const auth = run(["gh", "auth", "status"]);
  if (auth.code !== 0) {
    return halt("gh-auth", (auth.stderr.trim() || auth.stdout.trim()).split("\n")[0] ?? "");
  }
  const drives = driveTerminalsOf(main);
  const live = liveIn(drives);
  const report = live === undefined ? null : runningReport(live, asked, all);
  if (report !== null) {
    return statusLine({ status: "running", report });
  }
  refuseSession(drives);
  if ("problems" in driveRuns) {
    return halt("settings", problemsOf([driveRuns]).join("; "));
  }
  const dead = drives.find((drive) => drive !== live);
  if (dead !== undefined) {
    core(["kill", dead.address]);
  }
  for (const ended of [
    ...listed([`${ROLE_LABEL}=run`, `${CLONE_LABEL}=${main}`], true),
    ...listed([`${ROLE_LABEL}=deps`, `${CLONE_LABEL}=${main}`], true),
  ].filter((found) => found.state !== "live")) {
    const terminal = driveTerminalOf(core<CoreDetail>(["get", ended.address]));
    if (terminal !== null) {
      letGo(main, terminal);
    }
    core(["rm", ended.address]);
  }
  const runs = asked.runs ?? driveRuns.value ?? DEFAULT_RUNS;
  const keep = asked.keep ?? KEEP_DEFAULT;
  const { terminal } = app<{ readonly terminal: string }>([
    "do",
    "tab.new",
    JSON.stringify({
      space: space.id,
      name: DRIVE_TAB,
      folder: main,
      argv: loopArgv(join(import.meta.dirname, "drive.sh")),
      focus: false,
    }),
  ]);
  core(["label", terminal, ...driveLabels(main, runs, keep, plugin)]);
  const status = dead === undefined ? "started" : "restarted";
  return statusLine({
    status,
    report: startText(
      {
        status,
        terminal,
        tab: DRIVE_TAB,
        runs,
        keep,
      },
      macSleep(),
    ),
  });
};

const stopDrive = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("stop takes no argument");
  }
  const main = mainWorktree();
  if (main === null) {
    return halt("not-a-clone", "");
  }
  const drives = driveTerminalsOf(main);
  const live = liveIn(drives);
  const detail = live === undefined ? null : core<CoreDetail>(["get", live.address]);
  if (detail === null || roleOf(detail) !== "drive") {
    refuseSession(drives);
    return statusLine({ status: "none", report: stopText({ status: "none" }) });
  }
  if (stopStateOf(detail) !== "asked") {
    core(["label", detail.address, `${STOP_LABEL}=asked`]);
  }
  return statusLine({
    status: "stopping",
    report: stopText({
      status: "stopping",
      waitsFor: waitsForOf(childrenOf(main, detail.address)),
      looks: detail.status?.state === "working" || woken(detail),
    }),
  });
};

type EndNode = {
  readonly number: number;
  readonly url: string;
  readonly state: string;
  readonly closedAt: string | null;
  readonly assignees: { readonly nodes: readonly { readonly login: string }[] };
  readonly labels: { readonly nodes: readonly { readonly name: string }[] };
  readonly subIssues: {
    readonly nodes: readonly {
      readonly state: string;
      readonly createdAt: string;
      readonly author: { readonly login: string } | null;
      readonly labels: { readonly nodes: readonly { readonly name: string }[] };
    }[];
  };
  readonly comments: {
    readonly nodes: readonly {
      readonly url: string;
      readonly body: string;
      readonly createdAt: string;
      readonly author: { readonly login: string } | null;
    }[];
  };
  readonly closedByPullRequestsReferences: {
    readonly nodes: readonly {
      readonly url: string;
      readonly isDraft: boolean;
      readonly state: string;
    }[];
  };
};

const onlyMissing = (stdout: string): boolean => {
  const errors = field(parseJson(stdout), "errors");
  return (
    Array.isArray(errors) &&
    errors.length > 0 &&
    errors.every((error) => field(error, "type") === "NOT_FOUND")
  );
};

const readEnds = (
  full: string,
  login: string,
  numbers: readonly number[],
): ReadonlyMap<number, IssueEnd> => {
  if (numbers.length === 0) {
    return new Map();
  }
  const fields = numbers.map(
    (n) =>
      `i${n}: issue(number: ${n}) { number url state closedAt assignees(first: 20) { nodes { login } } labels(first: 100) { nodes { name } } subIssues(first: 50) { nodes { state createdAt author { login } labels(first: 50) { nodes { name } } } } comments(last: 100) { nodes { url body createdAt author { login } } } closedByPullRequestsReferences(first: 20, includeClosedPrs: true) { nodes { url isDraft state } } }`,
  );
  const slash = full.indexOf("/");
  const result = run([
    "gh",
    "api",
    "graphql",
    "-f",
    `query=query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${fields.join(" ")}}}`,
    "-f",
    `owner=${full.slice(0, slash)}`,
    "-f",
    `name=${full.slice(slash + 1)}`,
  ]);
  if (result.code !== 0 && !onlyMissing(result.stdout)) {
    throw new Failure(`gh api graphql: ${result.stderr.trim()}`);
  }
  const got = parsed(result.stdout, "gh api graphql") as {
    readonly data?: { readonly repository?: Readonly<Record<string, EndNode | null>> };
  };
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
                cutAtMs: cutAtOf(
                  node.subIssues.nodes.map(({ author, createdAt, labels }) => ({
                    login: author?.login ?? null,
                    createdAtMs: Date.parse(createdAt),
                    labels: labels.nodes.map((label) => label.name),
                  })),
                  login,
                ),
                stopComment: stopCommentOf(
                  node.comments.nodes.map(({ url, body, createdAt, author }) => ({
                    url,
                    body,
                    createdAtMs: Date.parse(createdAt),
                    login: author?.login ?? null,
                  })),
                  login,
                ),
              },
            ] as const,
          ],
    ),
  );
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
        "number,title,url,closingIssuesReferences",
      ]),
      "gh pr list",
    ) as readonly {
      readonly number: number;
      readonly title: string;
      readonly url: string;
      readonly closingIssuesReferences: readonly Ref[];
    }[]
  ).map((pr) => ({
    number: pr.number,
    title: pr.title,
    url: pr.url,
    closes: pr.closingIssuesReferences.map((issue) => issue.url),
  }));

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

const DRIVE_DASHBOARD: DashboardSpec = {
  label: DRIVE_DASHBOARD_LABEL,
  title: "drive dashboard",
  color: "C5DEF5",
  description: "Live status dashboard for drive.",
  marker: DRIVE_MARKER,
  body: renderDashboardBody({
    working: [],
    startWait: null,
    skillWaits: [],
    holding: [],
    waits: [],
    merged: [],
    queue: null,
    machines: [],
  }),
};

const QUEUE_DASHBOARD: DashboardSpec = {
  label: QUEUE_DASHBOARD_LABEL,
  title: "drive queue dashboard",
  color: "C5DEF5",
  description: "The issues drive could start and has not started.",
  marker: DRIVE_MARKER,
  body: renderQueueBody([]),
};

const depsLockNow = (full: string, now: number): DepsLock | null => {
  const n = lowestOpenDashboard(full, DEPS_DASHBOARD_LABEL);
  return n === null ? null : depsLockOf(commentsOf(full, n), now).holder;
};

const depsDashboardBody = (issues: readonly Issue[]): string =>
  issues
    .filter((issue) => issue.labels.includes(DEPS_DASHBOARD_LABEL))
    .toSorted((a, b) => a.number - b.number)[0]?.body ?? "";

type OwnComment = { readonly id: number; readonly body: string };

const machineRefreshed = (
  full: string,
  n: number,
  login: string,
  version: PluginVersion,
  now: number,
): OwnComment => {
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
      version,
      needs: null,
      stop: null,
      runs: 0,
      free: 0,
      heldUntil: null,
      weekly: null,
      going: [],
      passed: new Map(),
      missingSkills: [],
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

const labelEventsOf = (full: string, n: number): readonly LabelEvent[] =>
  lines<LabelEvent>(
    gh([
      "api",
      "--paginate",
      `repos/${full}/issues/${n}/timeline`,
      "--jq",
      '.[] | select(.event | IN("labeled", "unlabeled", "assigned", "unassigned", "commented")) | {event, actor: .actor.login, label: .label.name, body}',
    ]),
    "gh api timeline",
  );

const labelsRepaired = (full: string, login: string, n: number): void => {
  const claim = claimOf(full, n);
  if (!holds(claim, login) || byHand(claim.labels)) {
    return;
  }
  if (!claim.labels.includes("driving")) {
    labelEnsured("driving", ...LABELS.driving);
    gh(["issue", "edit", String(n), "--add-label", "driving"]);
  }
  if (claim.labels.includes("ask") && askOfLostReturn(labelEventsOf(full, n), login)) {
    gh(["issue", "edit", String(n), "--remove-label", "ask"]);
  }
};

type Announcer = {
  readonly dashboard: number;
  readonly own: OwnComment;
  readonly now: number;
};

type Place = { readonly full: string; readonly login: string; readonly announcer: Announcer };

const announced = ({ full, announcer }: Place, announcement: Announcement): void => {
  const { own, now } = announcer;
  commentEdited(full, own.id, heartbeatAt(own.body, new Date(now).toISOString(), announcement));
};

const heartbeatsNow = ({ full, announcer }: Place): readonly MachineHeartbeat[] =>
  parseHeartbeats(commentsOf(full, announcer.dashboard), announcer.now, HEARTBEAT_STALE_MS);

const walked = <Next, Action, End>(
  first: Next,
  stepFor: (next: Next) => Move<Next, Action, End>,
  act: (action: Action) => void,
): End => {
  let move = stepFor(first);
  for (;;) {
    for (const action of move.actions) {
      act(action);
    }
    if ("end" in move) {
      return move.end;
    }
    move = stepFor(move.next);
  }
};

const claimTried = (
  place: Place,
  issue: Issue,
  silent: ReadonlyMap<string, number | null>,
  orphan: boolean,
): ClaimEnd => {
  const { full, login } = place;
  const n = String(issue.number);
  const readAt = (next: ClaimNext): ClaimAt => {
    switch (next.step) {
      case "Claim":
        return next;
      case "TakeoverCheck": {
        const silentNow = silentMachinesOf(heartbeatsNow(place), login);
        return { ...next, takeable: next.gone.every((a) => takeable(silentNow, issue.number, a)) };
      }
      case "ClaimRead":
        return { ...next, claim: claimOf(full, issue.number) };
      case "ClaimCheck":
      case "RecoverRead":
        return { step: next.step, claim: claimOf(full, issue.number) };
    }
  };
  let adding = false;
  const act = (action: ClaimAction): void => {
    switch (action.do) {
      case "TakeoverAnnounce":
        announced(place, { kind: "taking-over", issue: issue.number, from: action.from });
        return;
      case "ClaimRemoveDead":
        gh(["issue", "edit", n, "--remove-assignee", action.logins.join(",")]);
        return;
      case "ClaimAdd":
        adding = true;
        gh(["issue", "edit", n, "--add-assignee", login]);
        return;
      case "ClaimUndo":
      case "RecoverUndo":
        gh(["issue", "edit", n, "--remove-assignee", login]);
        return;
      case "ClaimDriving":
        labelEnsured("driving", ...LABELS.driving);
        gh(["issue", "edit", n, "--add-label", "driving"]);
        return;
    }
  };
  const walk = (first: ClaimNext): ClaimEnd =>
    walked(first, (next) => claimStep(readAt(next), login), act);
  try {
    return walk({
      step: "Claim",
      gone: issue.assignees.filter((a) => takeable(silent, issue.number, a)),
      orphan,
    });
  } catch (error) {
    if (adding) {
      try {
        walk({ step: "RecoverRead" });
      } catch (again) {
        throw new Failure(
          `${messageOf(error)}; taking the claim back failed too: ${messageOf(again)}`,
        );
      }
    }
    throw error;
  }
};

const removed = (terminal: DriveTerminal): void => {
  if (terminal.live) {
    core(["kill", terminal.terminal]);
  }
  core(["rm", terminal.terminal]);
};

const closing = (main: string, terminal: DriveTerminal, action: ClosingAction): void => {
  if (action.do === "LetGo") {
    letGo(main, terminal);
  } else {
    removed(terminal);
  }
};

const gaveBack = (
  place: Place,
  main: string,
  run: Run,
  kind: GiveBackKind,
  body: string,
  askEnsured: () => void,
): GiveBackEnd => {
  const { full, login } = place;
  const n = String(run.issue);
  const readAt = (next: GiveBackNext): GiveBackAt => {
    switch (next.step) {
      case "GiveBack":
        return next;
      case "GiveBackCheck":
        return {
          ...next,
          contested: takenFrom(contestedIssuesOf(heartbeatsNow(place), login), run.issue, login),
        };
      case "FinishRead":
      case "ReturnComment":
        return {
          step: next.step,
          commented: returnedSince(commentsOf(full, run.issue), login, run.createdMs),
        };
      case "ReleaseClaim":
      case "ReturnClaim":
      case "FinishClaim":
        return { step: next.step, claim: claimOf(full, run.issue) };
    }
  };
  const act = (action: GiveBackAction): void => {
    switch (action.do) {
      case "LetGo":
      case "Removed":
        closing(main, run, { do: action.do });
        return;
      case "GiveBackAnnounce":
        announced(place, { kind: "giving-back", issue: run.issue });
        return;
      case "ReleaseEdit":
      case "ReturnRelease":
        gh(["issue", "edit", n, "--remove-assignee", login, "--remove-label", "driving"]);
        return;
      case "ReturnUnassign":
        gh(["issue", "edit", n, "--remove-assignee", login]);
        return;
      case "AskEnsured":
        askEnsured();
        return;
      case "ReturnComment":
        commentPosted(full, run.issue, body);
        return;
      case "ReturnAsk":
        gh(["issue", "edit", n, "--add-label", "ask"]);
        return;
      case "FinishEdit":
        gh(["issue", "edit", n, "--remove-label", "driving"]);
        return;
    }
  };
  return walked<GiveBackNext, GiveBackAction, GiveBackEnd>(
    { step: "GiveBack", kind },
    (next) => giveBackStep(readAt(next), login),
    act,
  );
};

const giveBackAnnounced = (place: Place, issue: number): boolean => {
  announced(place, { kind: "giving-back", issue });
  return !takenFrom(contestedIssuesOf(heartbeatsNow(place), place.login), issue, place.login);
};

const orphanFreed = ({ login }: Place, issue: number, { assignees }: Claim): void => {
  gh([
    "issue",
    "edit",
    String(issue),
    "--remove-assignee",
    login,
    ...(assignees.length > 1 ? [] : ["--remove-label", "driving"]),
  ]);
};

const orphanReleased = (place: Place, { number, assignees }: Issue): void => {
  if (!giveBackAnnounced(place, number)) {
    return;
  }
  const claim = claimOf(place.full, number);
  if (unchangedSince(claim, assignees)) {
    orphanFreed(place, number, claim);
  }
};

const ambiguousReturned = (
  place: Place,
  { number, url, assignees }: Issue,
  skills: readonly SkillEntry[],
  orphan: boolean,
  askEnsured: () => void,
): AmbiguousIssue | null => {
  if (orphan && !giveBackAnnounced(place, number)) {
    return null;
  }
  const claim = claimOf(place.full, number);
  const pick = resolveSkill(claim.labels, skills);
  if (!unchangedSince(claim, assignees) || pick.kind !== "ambiguous") {
    return null;
  }
  askEnsured();
  const comment = renderAmbiguousComment(pick.labels);
  if (commentsOf(place.full, number).at(-1)?.body !== comment) {
    commentPosted(place.full, number, comment);
  }
  if (orphan) {
    orphanFreed(place, number, claim);
  }
  gh(["issue", "edit", String(number), "--add-label", "ask"]);
  return { issue: number, url, labels: pick.labels };
};

type Drive = { readonly own: CoreDetail; readonly main: string };

const selfOf = (): string => {
  const self = process.env["HC_TERMINAL_ID"];
  return self === undefined || self === "" ? halt("not-drive", "HC_TERMINAL_ID is not set") : self;
};

const driveOf = (self: string, options: RunOptions = {}): Drive => {
  const own = core<CoreDetail>(["get", self], options);
  const main = own.labels?.[CLONE_LABEL];
  if (roleOf(own) !== "drive" && stopStateOf(own) === "stopped") {
    return halt("stopped", "");
  }
  if (roleOf(own) !== "drive" || main === undefined) {
    return halt("not-drive", `terminal ${self} is not the drive terminal of a clone`);
  }
  return own.status?.app === SESSION_AGENT ? halt("session", "") : { own, main };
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

const localIsoAt = (ms: number): string => localIsoOf(ms, -new Date(ms).getTimezoneOffset());

const labelledOf = (own: CoreDetail): Labelled | null => {
  const dir = own.labels?.[PLUGIN_LABEL] ?? "";
  const version = basename(dir);
  return versionOf(version) === null ? null : { version, dir, there: existsSync(dir) };
};

type Stepped = { readonly step: Step; readonly moves: Moves };

const updatedTo = (
  to: string,
  main: string,
  copy: Installed & { readonly kind: "installed" },
  moves: Moves,
  stepFor: (installed: Installed, moves: Moves) => Step,
): Stepped => {
  const { error } = updated(copy, main);
  const now = installedCopy(plugin, main);
  const why =
    error ??
    (now.kind === "installed" && isAbove(to, now.version)
      ? `the marketplace offers ${now.version}`
      : null);
  const kept = seenIn(
    now,
    ownVersion(plugin).version,
    why === null ? moves : { ...moves, update: { to, why: whyOf(why), atMs: Date.now() } },
  );
  return { step: stepFor(now, kept), moves: kept };
};

const stopAsked = (self: string): boolean =>
  stopStateOf(core<CoreDetail>(["get", self], nobody())) === "asked";

type FailedRound = {
  readonly status: "failed";
  readonly error: string;
  readonly events: RoundEvents;
  readonly failed: readonly FailedItem[];
};

const tick = (self: string, { own, main }: Drive): GoodReport | FailedRound => {
  const closed: Listing[] = [];
  const superseded: Listing[] = [];
  const cut: Listing[] = [];
  const ambiguous: AmbiguousIssue[] = [];
  const returned: Returned[] = [];
  const cleaned: LetGoNews[] = [];
  const started: Started[] = [];
  const failed: FailedItem[] = [];
  try {
    const runs = countOf(own.labels?.[RUNS_LABEL]) ?? DEFAULT_RUNS;
    const looked = appResult<Spaces>(["ls"]);
    if ("failed" in looked && !windowSilent(looked.failed)) {
      return halt("herdr", looked.failed);
    }
    const all = "ok" in looked ? looked.ok.spaces : [];
    const space = spaceOf(all, self);
    if ("ok" in looked && space === undefined) {
      return halt("herdr", `the drive terminal ${self} is in no space of Herdr.app`);
    }
    const full = repo();
    const login = gh(["api", "user", "--jq", ".login"]).trim();
    const now = Date.now();
    const dashboard = keptDashboard(full, DRIVE_DASHBOARD);
    const version = ownVersion(plugin);
    const machine = machineRefreshed(full, dashboard.number, login, version, now);
    if (space === undefined) {
      throw new Failure(`herdr-app ls: ${WINDOW_SILENT}`);
    }
    const origin = originDefault(main);
    const { excludeLabels, settledFiles, skills } = driveSettingsAt(main, origin.sha);
    const mapped = [...new Set(skills.map(({ skill }) => skill))];
    const skillsHere = installedSkills(main, mapped);
    const missingHere = mapped.filter((skill) => !skillsHere.has(skill));
    const letGoes = readLetGo(main);
    const comments = commentsOf(full, dashboard.number);
    const lock = depsLockNow(full, now);
    const heartbeats = parseHeartbeats(comments, now, HEARTBEAT_STALE_MS);
    const heartbeat = heartbeats.find((hb) => hb.commentId === machine.id);
    const contested = contestedIssuesOf(heartbeats, login);
    const queueDashboard = keptDashboard(full, QUEUE_DASHBOARD);
    const entries = queueOf(commentsOf(full, queueDashboard.number));
    const github = readGithub(full, excludeLabels);
    const terminals = childrenOf(main, self);
    const taken = github.issues
      .filter(
        (issue) =>
          issue.inSet &&
          (byHand(issue.labels) ||
            contested.has(issue.number) ||
            assignedTo(issue.assignees, login)),
      )
      .map((issue) => issue.number);
    const ends = readEnds(full, login, [
      ...new Set([
        ...terminals.flatMap((t) => (t.issue === null ? [] : [t.issue])),
        ...taken,
        ...letGoes.map((entry) => entry.issue),
      ]),
    ]);
    const depsBody = depsDashboardBody(github.issues);
    const lastRun = lastRunOf(depsBody);
    const known = newestKnown(heartbeats, lock, lastRun);
    const labelled = labelledOf(own);
    const stepFor = (copy: Installed, moves: Moves): Step =>
      stepOf(version, labelled, copy, known, moves, Date.now());
    const installed = installedCopy(plugin, main);
    const keptMoves = seenIn(installed, version.version, movesOf(own));
    const due = stepFor(installed, keptMoves);
    const state: TickState = {
      runs,
      terminals,
      ends,
      shown: shownOf(all),
      issues: github.issues,
      tries: triesOf(depsBody),
      depsStarts: depsStartsOf(own, version),
      version,
      depsVersion: lastRun?.version ?? null,
      behind: due.kind !== "current",
      stopping: false,
      login,
      silent: silentMachinesOf(heartbeats, login),
      depsLocked: lock !== null,
      others: othersOf(heartbeats, login),
      passed: heartbeat?.passed ?? new Map(),
      contested,
      settledFiles,
      skills,
      installedSkills: skillsHere,
      readySince: readySinceOf(entries),
      unstarted: unstartedOf(own),
      unclosed: new Set(),
      nowMs: now,
    };
    const round = roundOf(state);
    const urlOf = (issue: number | null): string | null =>
      issue === null
        ? null
        : (ends.get(issue)?.url ??
          github.issues.find((found) => found.number === issue)?.url ??
          null);
    const listing = (terminal: DriveTerminal): Listing => ({
      kind: terminal.kind,
      issue: terminal.issue,
      url: urlOf(terminal.issue),
      skill: terminal.skill,
      terminal: terminal.terminal,
    });
    const attempted = (step: FailedStep, issue: number | null, item: () => void): boolean => {
      try {
        item();
        return true;
      } catch (error) {
        if (error instanceof Halt) {
          throw error;
        }
        failed.push({ step, issue, url: urlOf(issue), error: messageOf(error) });
        return false;
      }
    };
    const place: Place = {
      full,
      login,
      announcer: { dashboard: dashboard.number, own: machine, now },
    };
    let askExists = github.askExists;
    const askEnsured = (): void => {
      if (!askExists) {
        labelEnsured("ask", ...LABELS.ask);
        askExists = true;
      }
    };
    for (const n of round.takenByHand) {
      attempted("unmark", n, () => {
        gh(["issue", "edit", String(n), "--remove-label", "driving"]);
      });
    }
    const toldAs = { closed, superseded, cut };
    const unfinished: DriveTerminal[] = [];
    for (const judged of round.judged) {
      const { terminal } = judged;
      const n = terminal.issue;
      const end = n === null ? undefined : ends.get(n);
      const way = wayOf(judged, end, state.shown);
      if (way.to === "goes-on") {
        if (
          n !== null &&
          end !== undefined &&
          (!end.labels.includes("driving") || end.labels.includes("ask"))
        ) {
          attempted("labels", n, () => {
            labelsRepaired(full, login, n);
          });
        }
      } else if (way.to === "close") {
        const done = attempted("close", n, () => {
          for (const action of way.actions) {
            closing(main, terminal, action);
          }
          if (way.told !== null) {
            toldAs[way.told].push(listing(terminal));
          }
        });
        if (!done) {
          unfinished.push(terminal);
        }
      } else {
        const done = attempted(way.kind === "Release" ? "release" : "return", n, () => {
          const body =
            way.kind === "Return"
              ? renderReturnComment(
                  returnContextOf(way.outcome, way.run, returnSourcesOf(end, way.run)),
                )
              : "";
          const ended = gaveBack(place, main, way.run, way.kind, body, askEnsured);
          const told = ended === "unreturned" && way.kind === "Finish" ? way.unreturned : ended;
          if (told === "superseded") {
            superseded.push(listing(terminal));
          } else if (told === "returned" && way.kind !== "Release") {
            returned.push({ ...listing(terminal), outcome: way.outcome });
          } else if (told === "released" && way.kind === "Release" && way.told === "cut") {
            cut.push(listing(terminal));
          }
        });
        if (!done) {
          unfinished.push(terminal);
        }
      }
    }
    const machines = new Set(heartbeats.map((hb) => hb.login.toLowerCase()));
    for (const entry of letGoes) {
      const step = letGoStep(entry, ends.get(entry.issue), login, machines, contested);
      attempted("cleanup", entry.issue, () => {
        if (step === "drop") {
          dropLetGo(main, entry);
        } else if (step === "clean") {
          const news = cleanLetGo(main, entry, login, origin.branch, urlOf(entry.issue));
          if (news !== null) {
            cleaned.push(news);
          }
        }
      });
    }
    const stopping = stopAsked(self);
    const handled: TickState = {
      ...state,
      stopping,
      unclosed: new Set(
        failed.flatMap(({ step, issue }) => (step === "close" && issue !== null ? [issue] : [])),
      ),
    };
    const planned = plan(handled);
    const issueOf = (n: number): Issue | undefined =>
      github.issues.find(({ number }) => number === n);
    const isOrphan = (n: number): boolean => planned.round.standings.get(n) === "orphan";
    if (!stopping && !handled.behind) {
      for (const { issue: n } of planned.round.ambiguous) {
        const issue = issueOf(n);
        if (issue !== undefined) {
          attempted("ambiguous", n, () => {
            const told = ambiguousReturned(place, issue, skills, isOrphan(n), askEnsured);
            if (told !== null) {
              ambiguous.push(told);
            }
          });
        }
      }
    }
    for (const { issue: n } of planned.round.missingSkills.filter((each) => isOrphan(each.issue))) {
      const issue = issueOf(n);
      if (issue !== undefined) {
        attempted("release", n, () => {
          orphanReleased(place, issue);
        });
      }
    }
    const goingJudged = planned.round.judged.filter((j) => j.outcome === "going");
    const goingOf = (terminal: DriveTerminal): Going => ({
      ...listing(terminal),
      status: terminal.status ?? "none",
    });
    const going = goingJudged.map(({ terminal }) => goingOf(terminal));
    const waitedFor = [...going, ...unfinished.map(goingOf)];
    const stop: Stop | null = !stopping
      ? null
      : terminals.length === 0
        ? { kind: "stopped" }
        : { kind: "stopping", waitsFor: waitsForOf(waitedFor) };
    const offered = handled.behind || stopping ? 0 : planned.round.free;
    const keptWeekly = heartbeat?.weekly ?? null;
    const keptHeldUntil =
      !stopping &&
      heartbeat !== undefined &&
      heartbeat.heldUntil !== null &&
      Date.parse(heartbeat.heldUntil) > now
        ? heartbeat.heldUntil
        : null;
    const canStart = planned.starts.length > 0 || planned.shared.length > 0;
    const labelHeld = heldLineOf(own);
    const keptHeld =
      !stopping &&
      labelHeld !== null &&
      Date.parse(labelHeld.until) > now &&
      now - Date.parse(labelHeld.readAt) < READING_FRESH_MS
        ? labelHeld
        : null;
    const reads = canStart
      ? keptHeld === null
      : needsReading(offered, planned.round.deps, keptWeekly, keptHeldUntil, now);
    const room = reads ? roomCheck(keepLabelOf(own)) : null;
    const readAtMs = Date.now();
    const weekly =
      room !== null && "sevenDay" in room
        ? weeklyOf(room.sevenDay, room.keep, readAtMs)
        : keptWeekly;
    const waitUntil =
      room !== null && room.status === "wait" ? localIsoAt(Date.parse(room.until)) : null;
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
              free: planned.slots - planned.starts.length,
              weekly: weeklyOf(room.sevenDay, room.keep, readAtMs),
              missingSkills: missingHere,
            },
            state.others,
            planned.passed,
            now,
          )
        : { starts: [], left: [], passed: planned.passed };
    const tried = new Set<number>();
    if (held !== null) {
      if (held !== keptHeld) {
        core(["label", self, `${HELD_LABEL}=${JSON.stringify(held)}`]);
      }
    } else {
      if (own.labels?.[HELD_LABEL] !== undefined) {
        core(["label", self, `${HELD_LABEL}=`]);
      }
      for (const s of [...planned.starts, ...deal.starts]) {
        if (started.length >= planned.round.free || stopAsked(self)) {
          break;
        }
        const run = (): void => {
          started.push({
            ...s,
            terminal: core<{ readonly address: string }>(
              childRun(main, space, s, process.env["PATH"] ?? "", randomUUID()),
            ).address,
            session: remoteName(space.name, topicOf(s)),
          });
        };
        if (s.kind === "deps") {
          const counted = depsStartsLine(depsStartCounted(handled, planned.round), version);
          core(["label", self, `${DEPS_STARTS_LABEL}=${counted}`]);
          run();
          continue;
        }
        tried.add(s.issue);
        const issue = issueOf(s.issue);
        if (issue === undefined) {
          continue;
        }
        attempted("claim", s.issue, () => {
          if (claimTried(place, issue, state.silent, isOrphan(s.issue)) === "started") {
            run();
          }
        });
      }
    }
    const claimsFailed = failed.filter(({ step }) => step === "claim");
    const unstarted = stillUnstarted(handled, planned, tried);
    const unstartedText = unstartedLine(
      new Map([
        ...unstarted,
        ...claimsFailed.flatMap(({ issue, error }) =>
          issue === null ? [] : [[issue, error] as const],
        ),
      ]),
    );
    if (unstartedText !== (own.labels?.[UNSTARTED_LABEL] ?? "")) {
      core(["label", self, `${UNSTARTED_LABEL}=${unstartedText}`]);
    }
    failed.push(
      ...[...unstarted].map(([issue, error]): FailedItem => ({
        step: "claim",
        issue,
        url: urlOf(issue),
        error,
      })),
    );
    const startedRuns = started.flatMap((s) => (s.kind === "deps" ? [] : [s.issue]));
    const readiness = readinessOf(handled, planned.round, tried, new Set(startedRuns));
    const { posts, deletes } = queueChanges(entries, readiness);
    for (const { issue, commentId } of deletes) {
      attempted("queue", issue, () => {
        commentDeleted(full, commentId);
      });
    }
    let posted = false;
    for (const issue of posts) {
      attempted("queue", issue, () => {
        commentPosted(full, queueDashboard.number, readyComment(issue));
        posted = true;
      });
    }
    const rows = queueRowsOf(
      posted ? queueOf(commentsOf(full, queueDashboard.number)) : entries,
      readiness,
      handled.issues,
    );
    const queueBody = renderQueueBody(rows);
    if (queueBody !== queueDashboard.body) {
      bodyEdited(full, queueDashboard.number, queueBody);
    }
    const { step, moves }: Stepped =
      due.kind === "update" && !stopping && installed.kind === "installed"
        ? updatedTo(due.to, main, installed, keptMoves, stepFor)
        : { step: due, moves: keptMoves };
    const movesText = step.kind === "current" ? "" : movesLine(moves);
    if (!stopping && movesText !== (own.labels?.[MOVES_LABEL] ?? "")) {
      core(["label", self, `${MOVES_LABEL}=${movesText}`]);
    }
    const needs = !stopping && step.kind === "held" ? { version: step.needs, why: step.why } : null;
    const versions: Versions = {
      version: versionText(version),
      needs,
      movesTo: !stopping && step.kind === "move" ? step.to : null,
      moved:
        labelled !== null && isAbove(version.version, labelled.version)
          ? { from: labelled.version, to: version.version }
          : null,
    };
    const since = new Date(now - MERGED_WINDOW_MS).toISOString();
    const merged = mergedSince(origin.branch, since);
    const runElsewhere = runElsewhereOf(heartbeats, login);
    const working = [...going, ...started];
    const free = Math.max(0, offered - startedRuns.length);
    const heldUntil = room === null ? (keptHeld?.until ?? keptHeldUntil) : waitUntil;
    const hasFree = free > 0 && heldUntil === null;
    const afterStarts = withStarted(planned.round, new Set(startedRuns));
    const sharedAfterStarts = withStarted(sharedRoundOf(handled), new Set(startedRuns));
    const allRuns = new Set([
      ...working.flatMap(({ issue }) => (issue === null ? [] : [issue])),
      ...runElsewhere,
    ]);
    const sharedCandidates = sharedCandidatesOf(handled, sharedAfterStarts);
    const machinesNow = machinesOf(heartbeats, {
      commentId: machine.id,
      login,
      version,
      needs,
      stop,
      missingSkills: missingHere,
    });
    const body = renderDashboardBody(
      snapshotOf(
        github.issues.filter((issue) => !issue.dashboard),
        startWaitOf(
          state.others.length > 0 || hasFree,
          state.depsLocked,
          runWaitsOf(handled, sharedAfterStarts, sharedCandidates, allRuns),
        ),
        skillWaitsOf(sharedCandidates, skills, machinesNow),
        holdingOf(handled, planned.round, sharedCandidatesOf(handled, planned.round), runElsewhere),
        holdWaits(handled.issues),
        merged.map((pr) => ({ number: pr.number, title: pr.title, url: pr.url })),
        { count: rows.length, number: queueDashboard.number },
        machinesNow,
      ),
    );
    if (body !== dashboard.body) {
      bodyEdited(full, dashboard.number, body);
    }
    const heartbeatBody = renderHeartbeat({
      login,
      version,
      needs,
      stop,
      runs,
      free,
      heldUntil,
      weekly,
      passed: deal.passed,
      missingSkills: missingHere,
      going: working.map((t) => ({ kind: t.kind, issue: t.issue, url: t.url })),
      updatedAtIso: new Date(now).toISOString(),
    });
    commentEdited(full, machine.id, heartbeatBody);
    const shown = { number: dashboard.number, url: dashboard.url };
    const holding =
      stop?.kind !== "stopping" && planned.round.free > startedRuns.length
        ? holdingOf(handled, planned.round, startableIssuesOf(handled, planned.round), runElsewhere)
        : [];
    const startWait = startWaitOf(
      hasFree,
      planned.round.deps === "going" || started.some(({ kind }) => kind === "deps"),
      runWaitsOf(handled, afterStarts, startableIssuesOf(handled, afterStarts), allRuns),
    );
    const digestNow = (): Digest => ({
      since,
      merged,
      waits: waitsOf(handled),
    });
    if (stop !== null) {
      const told = {
        ...versions,
        holding,
        missingSkills: [],
        closed,
        returned,
        superseded,
        cut,
        ambiguous,
        letGo: cleaned,
        failed,
        dashboard: shown,
      };
      return stop.kind === "stopped"
        ? { status: "stopped", ...told, digest: digestNow() }
        : { status: "stopping", ...told, going: waitedFor };
    }
    if (held !== null) {
      return {
        status: "held",
        runs,
        ...versions,
        holding,
        missingSkills: planned.round.missingSkills,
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
        cut,
        ambiguous,
        letGo: cleaned,
        failed,
        going,
        dashboard: shown,
      };
    }
    if (
      going.length === 0 &&
      started.length === 0 &&
      deal.left.length > 0 &&
      claimsFailed.length === 0
    ) {
      return {
        status: "waiting",
        runs,
        free,
        startWait,
        ...versions,
        holding,
        missingSkills: planned.round.missingSkills,
        left: deal.left,
        closed,
        returned,
        superseded,
        cut,
        ambiguous,
        letGo: cleaned,
        failed,
        dashboard: shown,
      };
    }
    if (!planned.idle) {
      return {
        status: "going",
        runs,
        free,
        startWait,
        ...versions,
        holding,
        missingSkills: planned.round.missingSkills,
        started,
        left: deal.left,
        closed,
        returned,
        superseded,
        cut,
        ambiguous,
        letGo: cleaned,
        failed,
        going,
        dashboard: shown,
      };
    }
    return {
      status: "idle",
      runs,
      free,
      startWait,
      ...versions,
      holding,
      missingSkills: planned.round.missingSkills,
      started: [],
      closed,
      returned,
      superseded,
      cut,
      ambiguous,
      letGo: cleaned,
      failed,
      dashboard: shown,
      digest: digestNow(),
    };
  } catch (error) {
    if (error instanceof Halt) {
      throw error;
    }
    return {
      status: "failed",
      error: messageOf(error),
      events: { started, closed, returned, superseded, cut, ambiguous, letGo: cleaned },
      failed,
    };
  }
};

const failingReport = (
  self: string,
  own: CoreDetail,
  { error, events, failed }: FailedRound,
  beganMs: number,
): FailingReport => {
  const { status, failing } = failingStep(failingOf(own), { beganMs, endedMs: Date.now(), error });
  const sinceMs = Date.parse(failing.since);
  const report: FailingReport = {
    status: "failing",
    since: localIsoAt(sinceMs),
    stopsAt: localIsoAt(sinceMs + FAILING_LIMIT_MS),
    error: failing.error,
    ...events,
    failed,
  };
  if (status === "stop") {
    throw new Halt(
      "failing",
      `${failing.error} (since ${localTimeOf(report.since)})`,
      reportText(report, "events"),
    );
  }
  core(["label", self, `${FAILING_LABEL}=${JSON.stringify(failing)}`]);
  return report;
};

const roundReport = (self: string, drive: Drive): Report => {
  const beganMs = Date.now();
  const round = tick(self, drive);
  if (round.status === "failed") {
    return failingReport(self, drive.own, round, beganMs);
  }
  if (drive.own.labels?.[FAILING_LABEL] !== undefined) {
    core(["label", self, `${FAILING_LABEL}=`]);
  }
  return round;
};

const NONE_SHOWN = "none";

const tellingOf = (shown: string | undefined, key: string | null): Telling => {
  if (shown === undefined) {
    return "first";
  }
  if (key === null || shown === key) {
    return "events";
  }
  return shown === NONE_SHOWN ? "first" : "full";
};

const toldLine = (self: string, own: CoreDetail, report: Report): string => {
  const shown = own.labels?.[SHOWN_LABEL];
  const key = report.status === "failing" || report.movesTo !== null ? null : reportKeyOf(report);
  const now = key ?? shown ?? NONE_SHOWN;
  const labels = [
    ...(now === shown ? [] : [`${SHOWN_LABEL}=${now}`]),
    ...(report.status !== "failing" && report.moved !== null ? [`${PLUGIN_LABEL}=${plugin}`] : []),
  ];
  if (labels.length > 0) {
    core(["label", self, ...labels]);
  }
  return statusLine({
    status: report.status,
    report: reportText(report, tellingOf(shown, key)),
  });
};

const waitOn = (self: string, seconds: number): HcAnswer => {
  const result = coreResult<{ readonly reason: string; readonly children: readonly unknown[] }>(
    ["wait", "--children", "any", self, "--timeout", String(seconds)],
    asTerminal(self),
  );
  if ("error" in result) {
    return halt("herdr", result.error.message);
  }
  if (result.ok.reason === "timeout") {
    return "timeout";
  }
  return result.ok.children.length > 0 ? "news" : "empty";
};

const nobody = (): RunOptions => ({
  env: Object.fromEntries(
    Object.entries(process.env).flatMap(([key, value]) =>
      key === "HC_TERMINAL_ID" || value === undefined ? [] : [[key, value]],
    ),
  ),
});

const look = (self: string, own: CoreDetail, heldWakes: boolean): WokeBy => {
  const began = Date.now();
  const held = heldWakes ? heldLineOf(own) : null;
  const heldIn = held === null ? null : Date.parse(held.until) - began;
  const answers: WaitAnswer[] = [];
  for (;;) {
    const step = waitStep(answers, Date.now() - began, heldIn);
    if (step.status === "woke") {
      return step.by;
    }
    if (step.status === "pause") {
      pause(step.seconds * 1000);
      answers.push({ seconds: step.seconds, answer: "paused" });
    } else {
      answers.push({ seconds: step.seconds, answer: waitOn(self, step.seconds) });
    }
  }
};

const DRIVE_SCRIPT = "skills/drive/scripts/drive.sh";

const upFailure = ({ dir }: Copy): string | null => {
  const result = run([join(dir, DRIVE_SCRIPT), "up"], { timeoutMs: UP_LIMIT_MS });
  return result.code === 0 && field(parseJson(result.stdout), "status") === "up"
    ? null
    : saidBy(result);
};

const comeFailedNow = (self: string, moves: Moves, to: string, why: string): Moves => {
  const failed = comeFailed(moves, {
    to,
    why: whyOf(`plugin ${to} did not come up: ${why}`),
    atMs: Date.now(),
  });
  core(["label", self, `${MOVES_LABEL}=${movesLine(failed)}`], nobody());
  return failed;
};

const newerCopy = (self: string, { own, main }: Drive): Copy | null => {
  const copies = candidatesOf(
    { version: ownVersion(plugin).version, dir: plugin },
    labelledOf(own),
    installedCopy(plugin, main),
    movesOf(own),
    Date.now(),
  );
  let moves = movesOf(own);
  for (const copy of copies) {
    const why = copy.dir === plugin ? null : upFailure(copy);
    if (why === null) {
      return copy.dir === plugin ? null : copy;
    }
    moves = comeFailedNow(self, moves, copy.version, why);
  }
  return null;
};

const servedBy = (self: string, { version, dir }: Copy): string => {
  const result = run([join(dir, DRIVE_SCRIPT), "serve"]);
  if (isObject(parseJson(result.stdout))) {
    return result.stdout;
  }
  comeFailedNow(self, movesOf(driveOf(self, nobody()).own), version, saidBy(result));
  return statusLine({ status: "failing", report: "" });
};

const lastRound = (self: string, report: Report & { readonly status: "stopped" }): string => {
  if (stopAsked(self)) {
    core(["label", self, `${STOP_LABEL}=stopped`, `${ROLE_LABEL}=`]);
    throw new Halt("stopped", "", reportText(report, "full"));
  }
  core([
    "label",
    self,
    `${SHOWN_LABEL}=`,
    ...(report.moved === null ? [] : [`${PLUGIN_LABEL}=${plugin}`]),
  ]);
  return statusLine({ status: "idle", report: reportText(report, "events") });
};

const rounds = (self: string, first: CoreDetail): string => {
  let own = first;
  for (;;) {
    const fresh = own.labels?.[SHOWN_LABEL] === undefined;
    const by = fresh ? null : look(self, own, failingOf(own) === null);
    const news = by === "news" || (by === "held" && heldLineOf(own)?.reason === "usage");
    const drive = driveOf(self);
    const report = roundReport(self, drive);
    if (report.status === "stopped") {
      return lastRound(self, report);
    }
    const moving = report.status !== "failing" && report.movesTo !== null;
    const changed =
      report.status !== "failing" &&
      !moving &&
      (news || reportKeyOf(report) !== drive.own.labels?.[SHOWN_LABEL]);
    if (fresh || changed || hasEvents(report)) {
      return toldLine(self, drive.own, report);
    }
    if (moving) {
      return statusLine({ status: report.status, report: "" });
    }
    own = driveOf(self, nobody()).own;
  }
};

const serve = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("serve takes no argument");
  }
  const self = selfOf();
  const drive = driveOf(self, nobody());
  const newer = newerCopy(self, drive);
  return newer === null ? rounds(self, drive.own) : servedBy(self, newer);
};

const up = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("up takes no argument");
  }
  driveOf(selfOf(), nobody());
  return statusLine({ status: "up", version: versionText(ownVersion(plugin)) });
};

const labelsNow = (self: string): Readonly<Record<string, unknown>> => {
  const labels = field(parseJson(run(["hc", "get", "--json", self], nobody()).stdout), "labels");
  return isObject(labels) ? labels : {};
};

const LABEL_LOOKS = 60;

const LABEL_LOOK_MS = 500;

const labelAwaited = (self: string): void => {
  for (let looks = 0; looks < LABEL_LOOKS && labelsNow(self)[ROLE_LABEL] !== "drive"; looks += 1) {
    pause(LABEL_LOOK_MS);
  }
};

const servingCopy = (self: string): string => {
  if (existsSync(join(plugin, DRIVE_SCRIPT))) {
    return plugin;
  }
  const labelled = labelsNow(self)[PLUGIN_LABEL];
  return typeof labelled === "string" ? labelled : plugin;
};

const printed = (text: string): void => {
  writeFileSync(1, text);
};

const stateShown = (state: "working" | "error"): void => {
  printed(`\u001B]7501;app=${DRIVE_AGENT}:state=${state}\u001B\\`);
};

const readUntilEmpty = (terminal: number): void => {
  const buffer = Buffer.alloc(4096);
  try {
    for (;;) {
      readSync(terminal, buffer);
    }
  } catch (error) {
    if (field(error, "code") !== "EAGAIN") {
      throw error;
    }
  }
};

const typedDropped = (): void => {
  if (!isatty(0)) {
    return;
  }
  const terminal = openSync("/dev/tty", constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    readUntilEmpty(terminal);
  } finally {
    closeSync(terminal);
  }
};

const lineCame = (): boolean => readSync(0, Buffer.alloc(4096)) > 0;

const askingNobody = (): RunOptions => ({
  env: environment({
    GIT_TERMINAL_PROMPT: "0",
    SSH_ASKPASS: process.env["SSH_ASKPASS"] ?? "false",
    SSH_ASKPASS_REQUIRE: "force",
  }),
});

const loop = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("loop takes no argument");
  }
  const self = selfOf();
  stateShown("working");
  labelAwaited(self);
  for (;;) {
    const { next, say } = loopStep(
      run([join(servingCopy(self), DRIVE_SCRIPT), "serve"], askingNobody()),
    );
    if (say !== "") {
      printed(`${localTimeOf(localIsoAt(Date.now()))}\n${say}\n\n`);
    }
    if (next === "retry") {
      pause(POLL_SECONDS * 1000);
    }
    if (next === "end") {
      typedDropped();
      return "";
    }
    if (next === "wait") {
      typedDropped();
      stateShown("error");
      if (!lineCame()) {
        return "";
      }
      stateShown("working");
    }
  }
};

const SUBCOMMANDS: Readonly<Record<Subcommand, (args: readonly string[]) => string>> = {
  start,
  stop: stopDrive,
  serve,
  up,
  loop,
};

const isSubcommand = (command: string | undefined): command is Subcommand =>
  command !== undefined && Object.hasOwn(SUBCOMMANDS, command);

const main = (argv: readonly string[]): string => {
  if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) {
    return USAGE;
  }
  const [command, ...rest] = argv;
  if (!isSubcommand(command)) {
    throw new UsageError(command === undefined ? "" : `unknown subcommand: ${command}`);
  }
  try {
    return SUBCOMMANDS[command](rest);
  } catch (error) {
    if (!(error instanceof Halt)) {
      throw error;
    }
    if (command === "serve" && error.reason !== "not-drive" && error.reason !== "session") {
      run(["hc", "label", "--json", selfOf(), `${FAILING_LABEL}=`, `${SHOWN_LABEL}=`]);
    }
    const message = stopMessage(error.reason, command, error.detail);
    if (command === "up") {
      throw new Failure(message);
    }
    return stop(error.reason, error.events === "" ? message : `${message}\n${error.events}`);
  }
};

export const drive = (args: readonly string[]): RunResult => ended("drive", USAGE, main, args);

entry(import.meta.url, "drive", USAGE, main);
