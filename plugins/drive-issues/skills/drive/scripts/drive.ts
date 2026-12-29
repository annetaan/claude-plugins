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
  type Dashboard,
  type DashboardSpec,
} from "../../../scripts/dashboards.ts";
import { LABELS } from "../../../scripts/pure/labels.ts";
import {
  DEPS_DASHBOARD_LABEL,
  DRIVE_DASHBOARD_LABEL,
  MARK_LABEL,
  QUEUE_DASHBOARD_LABEL,
} from "../../../scripts/pure/issue-set.ts";
import { originDefault, readGithub, repo, type Issue } from "../../../scripts/open-issues.ts";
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
import { CLONE_LABEL, otherProgramOf, ROLE_LABEL, type CoreDetail } from "./pure/drive-terminal.ts";
import { field, isObject, parseJson } from "../../../scripts/pure/json.ts";
import { SETTINGS_PATH, usableOf, type SkillEntry } from "../../../scripts/pure/drive-settings.ts";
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
  DRIVE_AGENT,
  DRIVE_TAB,
  driveTerminalOf,
  localIsoOf,
  loopArgv,
  POLL_SECONDS,
  remoteName,
  shownOf,
  spaceOf,
  topicOf,
  waitStep,
  windowSilence,
  type HcAnswer,
  type WaitAnswer,
  type WokeBy,
  type AppSpace,
  type DriveTerminal,
  type Start,
} from "./pure/herdr.ts";
import {
  changedFrom,
  DEFAULT_RUNS,
  depsStartsIn,
  FAILING_LIMIT_MS,
  failingStep,
  KEEP_LABEL,
  labelsOf,
  memoryOf,
  PLUGIN_LABEL,
  RUNS_LABEL,
  STOP_LABEL,
  type HeldLine,
  type Memory,
  type MemoryChange,
} from "./pure/memory.ts";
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
  judgedOf,
  plan,
  readinessOf,
  runWaitsOf,
  sharedCandidatesOf,
  sharedSurveyOf,
  startWaitOf,
  stillUnstarted,
  depsStartCounted,
  takenByHandOf,
  waitsOf,
  withStarted,
  type AmbiguousIssue,
  type IssueEnd,
  type Judged,
  type Plan,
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
import { markWaitsOf } from "./pure/marks.ts";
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
  endingOf,
  hasEvents,
  localTimeOf,
  reportKeyOf,
  reportText,
  startText,
  STOP_MEANINGS,
  stopMessage,
  stopText,
  type FailedItem,
  type FailedStep,
  type FailingReport,
  type Going,
  type GoodReport,
  type Listing,
  type Merged,
  type Report,
  type TickEvents,
  type Started,
  type StopReason,
  type Subcommand,
  type Telling,
  type Versions,
} from "./pure/report.ts";

const UP_LIMIT_MS = 60_000;

const USAGE = `usage: drive.sh start [runs=<n>] [keep=<n>]   open the drive of this clone in the tab ${DRIVE_TAB} of this Herdr.app space
       drive.sh stop                          ask the drive of this clone to end once its runs are done, from any session of the clone
       drive.sh serve                         tick until the drive has something to say, run only in the drive's own terminal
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
        runs=<n>  how many runs go at once. Without it the key runs, a whole number from 1 in the front matter
                  of ${SETTINGS_PATH} on origin's default branch, and ${DEFAULT_RUNS} without that line. A line
                  that cannot be read stops with settings, with runs=<n> too, unless a live drive runs.
        keep=<n>  the whole percent, 0 to 100, of the 7-day usage window left unused, ${KEEP_DEFAULT} without it.
        "started"     the drive runs in a new tab.
        "restarted"   the same, after a drive of this clone whose program had ended was removed.
        "running"     a live drive of this clone runs. The arguments given are set on it, and a stop asked of it is
                      taken back. A drive that waits after a stop is made to tick again.
stop    Takes no argument and needs neither Herdr.app nor GitHub nor the settings.
        "none"        no live drive of this clone runs, and nothing was written.
        "stopping"    the live drive is asked to stop now, or was already. One that waits after a stop is made
                      to tick again.
serve   Takes no argument. It has no time limit: it returns once there is something to say, and with an empty report
        when a run's news or the end of a hold brought nothing to say or the drive moves to a newer version next.
        While nothing was told since the drive opened or last stopped, it ticks at once and tells that tick in full.
        "going"       a run or deps works, or a run started now.
        "waiting"     nothing works, and an issue was left to another member.
        "held"        something could start, but the usage has no room.
        "stopping"    the drive was asked to stop and waits for what still goes.
        "idle"        nothing works and nothing can start. The report carries the digest. It is also the status when a
                      stop was taken back during the last tick, with the events of that tick alone.
        "failing"     the tick failed, and the next call tries again. The report is empty when the serve of a newer
                      version printed no JSON object.
up      {"status":"up","version"}: this copy runs in the terminal of a drive, with this plugin version. It takes no
        argument, changes nothing and prints no stop: anywhere else it exits 1. The serve of an older version gives it
        ${UP_LIMIT_MS / 1000} seconds to answer.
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

const remember = (address: string, change: MemoryChange, options: RunOptions = {}): void => {
  const labels = labelsOf(change);
  if (labels.length > 0) {
    core(["label", address, ...labels], options);
  }
};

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

const refuseOccupied = ({ address }: Listed): void => {
  const program = otherProgramOf(core<CoreDetail>(["get", address]));
  if (program !== null) {
    halt("occupied", `${program} in terminal ${address}`);
  }
};

const woken = ({ address, status }: CoreDetail): boolean => {
  if (status?.state !== "error") {
    return false;
  }
  core(["send", address, "tick again"]);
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
  const before = memoryOf(core<CoreDetail>(["get", address]));
  if (before.role !== "drive") {
    return null;
  }
  const tookBack = before.stop === "asked";
  remember(address, {
    ...(asked.runs === null ? {} : { runs: asked.runs }),
    ...(asked.keep === null ? {} : { keep: asked.keep, held: null }),
    ...(tookBack ? { stop: null } : {}),
  });
  const detail = core<CoreDetail>(["get", address]);
  const memory = memoryOf(detail);
  if (memory.role !== "drive") {
    remember(address, { stop: "stopped" });
    return null;
  }
  return startText(
    {
      status: "running",
      terminal: address,
      space: spaceOf(all, address)?.name ?? null,
      runs: memory.runs,
      keep: memory.keep,
      tookBack,
      woken: woken(detail),
    },
    macSleep(),
  );
};

const driveSettingsAt = (main: string, ref: string) => {
  const settings = settingsAt(main, ref);
  const read = usableOf(settings);
  return "problems" in read
    ? halt("settings", read.problems.join("; "))
    : { runs: settings.runs, ...read.usable };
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
  const { runs: runsSet } = driveSettingsAt(main, originDefault(main).sha);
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
  const dead = drives.find((drive) => drive !== live);
  if (dead !== undefined) {
    refuseOccupied(dead);
  }
  if ("problems" in runsSet) {
    return halt("settings", runsSet.problems.join("; "));
  }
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
  const runs = asked.runs ?? runsSet.value ?? DEFAULT_RUNS;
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
  remember(terminal, { role: "drive", clone: main, runs, keep, plugin });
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
  const live = liveIn(driveTerminalsOf(main));
  const detail = live === undefined ? null : core<CoreDetail>(["get", live.address]);
  const memory = detail === null ? null : memoryOf(detail);
  if (detail === null || memory?.role !== "drive") {
    return statusLine({ status: "none", report: stopText({ status: "none" }) });
  }
  if (memory.stop !== "asked") {
    remember(detail.address, { stop: "asked" });
  }
  return statusLine({
    status: "stopping",
    report: stopText({
      status: "stopping",
      waitsFor: waitsForOf(childrenOf(main, detail.address)),
      ticks: detail.status?.state === "working" || woken(detail),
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
    marks: { unmarked: 0, keptOut: [] },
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

type Drive = { readonly main: string; readonly memory: Memory };

const selfOf = (): string => {
  const self = process.env["HC_TERMINAL_ID"];
  return self === undefined || self === "" ? halt("not-drive", "HC_TERMINAL_ID is not set") : self;
};

const driveOf = (self: string, options: RunOptions = {}): Drive => {
  const memory = memoryOf(core<CoreDetail>(["get", self], options));
  const { role, clone: main, stop: stopState } = memory;
  if (role !== "drive" && stopState === "stopped") {
    return halt("stopped", "");
  }
  if (role !== "drive" || main === null) {
    return halt("not-drive", `terminal ${self} is not the drive terminal of a clone`);
  }
  return { main, memory };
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

const labelledOf = (memory: Memory): Labelled | null => {
  const dir = memory.plugin ?? "";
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
  memoryOf(core<CoreDetail>(["get", self], nobody())).stop === "asked";

const NO_MOVES: Moves = { seen: null, update: null, come: [] };

type FailedTick = {
  readonly status: "failed";
  readonly error: string;
  readonly events: TickEvents;
  readonly failed: readonly FailedItem[];
};

type Ledger = {
  readonly tell: <K extends keyof TickEvents>(kind: K, item: TickEvents[K][number]) => void;
  readonly attempted: (
    step: FailedStep,
    issue: number | null,
    url: string | null,
    item: () => void,
  ) => boolean;
  readonly failedStill: (items: readonly FailedItem[]) => void;
  readonly events: () => TickEvents;
  readonly failed: () => readonly FailedItem[];
};

const newLedger = (): Ledger => {
  let events: TickEvents = {
    started: [],
    closed: [],
    returned: [],
    superseded: [],
    cut: [],
    ambiguous: [],
    letGo: [],
  };
  let failed: readonly FailedItem[] = [];
  const failedStill = (items: readonly FailedItem[]): void => {
    failed = [...failed, ...items];
  };
  return {
    tell: (kind, item) => {
      events = { ...events, [kind]: [...events[kind], item] };
    },
    attempted: (step, issue, url, item) => {
      try {
        item();
        return true;
      } catch (error) {
        if (error instanceof Halt) {
          throw error;
        }
        failedStill([{ step, issue, url, error: messageOf(error) }]);
        return false;
      }
    },
    failedStill,
    events: () => events,
    failed: () => failed,
  };
};

type Found = {
  readonly self: string;
  readonly main: string;
  readonly memory: Memory;
  readonly place: Place;
  readonly space: AppSpace;
  readonly branch: string;
  readonly issues: readonly Issue[];
  readonly state: TickState;
  readonly missingHere: readonly string[];
  readonly letGoes: ReturnType<typeof readLetGo>;
  readonly heartbeats: readonly MachineHeartbeat[];
  readonly dashboard: Dashboard;
  readonly queue: {
    readonly dashboard: Dashboard;
    readonly entries: ReturnType<typeof queueOf>;
  };
  readonly move: {
    readonly labelled: Labelled | null;
    readonly installed: Installed;
    readonly moves: Moves;
    readonly due: Step;
    readonly stepFor: (copy: Installed, moves: Moves) => Step;
  };
  readonly askEnsured: () => void;
};

const spacesAround = (
  self: string,
):
  | { readonly silence: string }
  | { readonly all: readonly AppSpace[]; readonly space: AppSpace } => {
  const looked = appResult<Spaces>(["ls"]);
  if ("failed" in looked) {
    return { silence: windowSilence(looked.failed) ?? halt("herdr", looked.failed) };
  }
  const all = looked.ok.spaces;
  return {
    all,
    space:
      spaceOf(all, self) ?? halt("herdr", `the drive terminal ${self} is in no space of Herdr.app`),
  };
};

const askEnsurer = (exists: boolean): (() => void) => {
  let there = exists;
  return () => {
    if (!there) {
      labelEnsured("ask", ...LABELS.ask);
      there = true;
    }
  };
};

const issuesToRead = (
  issues: readonly Issue[],
  terminals: readonly DriveTerminal[],
  letGoes: Found["letGoes"],
  contested: TickState["contested"],
  login: string,
): readonly number[] => {
  const taken = issues.filter(
    (issue) =>
      issue.inSet &&
      (byHand(issue.labels) || contested.has(issue.number) || assignedTo(issue.assignees, login)),
  );
  return [
    ...new Set([
      ...terminals.flatMap((t) => (t.issue === null ? [] : [t.issue])),
      ...taken.map((issue) => issue.number),
      ...letGoes.map((entry) => entry.issue),
    ]),
  ];
};

const ownHeartbeat = (
  heartbeats: readonly MachineHeartbeat[],
  { announcer }: Place,
): MachineHeartbeat | undefined => heartbeats.find((hb) => hb.commentId === announcer.own.id);

const readTick = (self: string, { main, memory }: Drive): Found => {
  const around = spacesAround(self);
  const full = repo();
  const login = gh(["api", "user", "--jq", ".login"]).trim();
  const now = Date.now();
  const dashboard = keptDashboard(full, DRIVE_DASHBOARD);
  const version = ownVersion(plugin);
  const own = machineRefreshed(full, dashboard.number, login, version, now);
  const place: Place = { full, login, announcer: { dashboard: dashboard.number, own, now } };
  if ("silence" in around) {
    throw new Failure(`herdr-app ls: ${around.silence}`);
  }
  const { all, space } = around;
  const origin = originDefault(main);
  const { excludeLabels, settledFiles, skills } = driveSettingsAt(main, origin.sha);
  const mapped = [...new Set(skills.map(({ skill }) => skill))];
  const skillsHere = installedSkills(main, mapped);
  const letGoes = readLetGo(main);
  const comments = commentsOf(full, dashboard.number);
  const lock = depsLockNow(full, now);
  const heartbeats = parseHeartbeats(comments, now, HEARTBEAT_STALE_MS);
  const contested = contestedIssuesOf(heartbeats, login);
  const queueDashboard = keptDashboard(full, QUEUE_DASHBOARD);
  const entries = queueOf(commentsOf(full, queueDashboard.number));
  const { issues, labelsThere } = readGithub(full, excludeLabels);
  if (!labelsThere.auto) {
    labelEnsured(MARK_LABEL, ...LABELS.auto);
  }
  const terminals = childrenOf(main, self);
  const ends = readEnds(full, login, issuesToRead(issues, terminals, letGoes, contested, login));
  const depsBody = depsDashboardBody(issues);
  const lastRun = lastRunOf(depsBody);
  const known = newestKnown(heartbeats, lock, lastRun);
  const labelled = labelledOf(memory);
  const stepFor = (copy: Installed, moves: Moves): Step =>
    stepOf(version, labelled, copy, known, moves, Date.now());
  const installed = installedCopy(plugin, main);
  const moves = seenIn(installed, version.version, memory.moves);
  const due = stepFor(installed, moves);
  return {
    self,
    main,
    memory,
    place,
    space,
    branch: origin.branch,
    issues,
    state: {
      runs: memory.runs,
      terminals,
      ends,
      shown: shownOf(all),
      issues,
      tries: triesOf(depsBody),
      depsStarts: depsStartsIn(memory.depsStarts, version),
      version,
      depsVersion: lastRun?.version ?? null,
      behind: due.kind !== "current",
      stopping: false,
      login,
      silent: silentMachinesOf(heartbeats, login),
      depsLocked: lock !== null,
      others: othersOf(heartbeats, login),
      passed: ownHeartbeat(heartbeats, place)?.passed ?? new Map(),
      contested,
      settledFiles,
      skills,
      installedSkills: skillsHere,
      readySince: readySinceOf(entries),
      unstarted: memory.unstarted,
      unclosed: new Set(),
      nowMs: now,
    },
    missingHere: mapped.filter((skill) => !skillsHere.has(skill)),
    letGoes,
    heartbeats,
    dashboard,
    queue: { dashboard: queueDashboard, entries },
    move: { labelled, installed, moves, due, stepFor },
    askEnsured: askEnsurer(labelsThere.ask),
  };
};

const urlIn = ({ ends, issues }: TickState, issue: number | null): string | null =>
  issue === null
    ? null
    : (ends.get(issue)?.url ?? issues.find((found) => found.number === issue)?.url ?? null);

const listingIn = (state: TickState, terminal: DriveTerminal): Listing => ({
  kind: terminal.kind,
  issue: terminal.issue,
  url: urlIn(state, terminal.issue),
  skill: terminal.skill,
  terminal: terminal.terminal,
});

type Settled = {
  readonly state: TickState;
  readonly unfinished: readonly DriveTerminal[];
};

const terminalSettled = (
  { main, place, state, askEnsured }: Found,
  judged: Judged,
  ledger: Ledger,
): boolean => {
  const { terminal } = judged;
  const n = terminal.issue;
  const url = urlIn(state, n);
  const listing = listingIn(state, terminal);
  const end = n === null ? undefined : state.ends.get(n);
  const way = wayOf(judged, end, state.shown);
  if (way.to === "goes-on") {
    if (
      n !== null &&
      end !== undefined &&
      (!end.labels.includes("driving") || end.labels.includes("ask"))
    ) {
      ledger.attempted("labels", n, url, () => {
        labelsRepaired(place.full, place.login, n);
      });
    }
    return true;
  }
  if (way.to === "close") {
    return ledger.attempted("close", n, url, () => {
      for (const action of way.actions) {
        closing(main, terminal, action);
      }
      if (way.told !== null) {
        ledger.tell(way.told, listing);
      }
    });
  }
  return ledger.attempted(way.kind === "Release" ? "release" : "return", n, url, () => {
    const body =
      way.kind === "Return"
        ? renderReturnComment(returnContextOf(way.outcome, way.run, returnSourcesOf(end, way.run)))
        : "";
    const ended = gaveBack(place, main, way.run, way.kind, body, askEnsured);
    const told = ended === "unreturned" && way.kind === "Finish" ? way.unreturned : ended;
    if (told === "superseded") {
      ledger.tell("superseded", listing);
    } else if (told === "returned" && way.kind !== "Release") {
      ledger.tell("returned", { ...listing, outcome: way.outcome });
    } else if (told === "released" && way.kind === "Release" && way.told === "cut") {
      ledger.tell("cut", listing);
    }
  });
};

const letGoesSettled = (
  { main, place: { login }, branch, state, letGoes, heartbeats }: Found,
  ledger: Ledger,
): void => {
  const machines = new Set(heartbeats.map((hb) => hb.login.toLowerCase()));
  for (const entry of letGoes) {
    const url = urlIn(state, entry.issue);
    const step = letGoStep(entry, state.ends.get(entry.issue), login, machines, state.contested);
    ledger.attempted("cleanup", entry.issue, url, () => {
      if (step === "drop") {
        dropLetGo(main, entry);
      } else if (step === "clean") {
        const news = cleanLetGo(main, entry, login, branch, url);
        if (news !== null) {
          ledger.tell("letGo", news);
        }
      }
    });
  }
};

const settleRuns = (found: Found, ledger: Ledger): Settled => {
  const { self, state } = found;
  for (const n of takenByHandOf(state.issues)) {
    ledger.attempted("unmark", n, urlIn(state, n), () => {
      gh(["issue", "edit", String(n), "--remove-label", "driving"]);
    });
  }
  const unfinished: DriveTerminal[] = [];
  for (const judged of judgedOf(state)) {
    if (!terminalSettled(found, judged, ledger)) {
      unfinished.push(judged.terminal);
    }
  }
  letGoesSettled(found, ledger);
  return {
    state: {
      ...state,
      stopping: stopAsked(self),
      unclosed: new Set(
        ledger
          .failed()
          .flatMap(({ step, issue }) => (step === "close" && issue !== null ? [issue] : [])),
      ),
    },
    unfinished,
  };
};

type Begun = {
  readonly started: readonly Started[];
  readonly tried: ReadonlySet<number>;
  readonly claimFailed: boolean;
  readonly free: number;
  readonly held: HeldLine | null;
  readonly heldUntil: string | null;
  readonly weekly: Weekly | null;
  readonly left: Deal["left"];
  readonly passed: Deal["passed"];
};

const isOrphan = ({ survey }: Plan, n: number): boolean => survey.standings.get(n) === "orphan";

const issueIn = ({ issues }: Found, n: number): Issue | undefined =>
  issues.find(({ number }) => number === n);

const unstartableHandedBack = (
  found: Found,
  { state }: Settled,
  planned: Plan,
  ledger: Ledger,
): void => {
  const { place, askEnsured } = found;
  const { ambiguous, missingSkills } = planned.survey;
  for (const { issue: n } of state.stopping || state.behind ? [] : ambiguous) {
    const issue = issueIn(found, n);
    if (issue !== undefined) {
      ledger.attempted("ambiguous", n, urlIn(state, n), () => {
        const orphan = isOrphan(planned, n);
        const told = ambiguousReturned(place, issue, state.skills, orphan, askEnsured);
        if (told !== null) {
          ledger.tell("ambiguous", told);
        }
      });
    }
  }
  for (const { issue: n } of missingSkills.filter((each) => isOrphan(planned, each.issue))) {
    const issue = issueIn(found, n);
    if (issue !== undefined) {
      ledger.attempted("release", n, urlIn(state, n), () => {
        orphanReleased(place, issue);
      });
    }
  }
};

const slotsOffered = ({ behind, stopping }: TickState, { survey }: Plan): number =>
  behind || stopping ? 0 : survey.free;

type Room = Pick<Begun, "held" | "heldUntil" | "weekly" | "passed" | "left"> & {
  readonly keptHeld: HeldLine | null;
  readonly starts: Deal["starts"];
};

const readRoom = (
  { memory, place, heartbeats, missingHere }: Found,
  { state }: Settled,
  planned: Plan,
): Room => {
  const { login, stopping, nowMs: now } = state;
  const heartbeat = ownHeartbeat(heartbeats, place);
  const keptWeekly = heartbeat?.weekly ?? null;
  const keptHeldUntil =
    !stopping &&
    heartbeat !== undefined &&
    heartbeat.heldUntil !== null &&
    Date.parse(heartbeat.heldUntil) > now
      ? heartbeat.heldUntil
      : null;
  const canStart = planned.starts.length > 0 || planned.shared.length > 0;
  const keptHeld =
    !stopping &&
    memory.held !== null &&
    Date.parse(memory.held.until) > now &&
    now - Date.parse(memory.held.readAt) < READING_FRESH_MS
      ? memory.held
      : null;
  const reads = canStart
    ? keptHeld === null
    : needsReading(
        slotsOffered(state, planned),
        planned.survey.deps,
        keptWeekly,
        keptHeldUntil,
        now,
      );
  const room = reads ? roomCheck(memory.keep) : null;
  const readAtMs = Date.now();
  const waitUntil =
    room !== null && room.status === "wait" ? localIsoAt(Date.parse(room.until)) : null;
  const heldNow =
    room === null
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
  return {
    ...deal,
    keptHeld,
    held: canStart ? heldNow : null,
    heldUntil: room === null ? (keptHeld?.until ?? keptHeldUntil) : waitUntil,
    weekly:
      room !== null && "sevenDay" in room
        ? weeklyOf(room.sevenDay, room.keep, readAtMs)
        : keptWeekly,
  };
};

const startsTried = (
  found: Found,
  { state }: Settled,
  planned: Plan,
  starts: readonly Start[],
  ledger: Ledger,
): ReadonlySet<number> => {
  const { self, main, place, space } = found;
  const tried = new Set<number>();
  for (const s of starts) {
    if (ledger.events().started.length >= planned.survey.free || stopAsked(self)) {
      break;
    }
    const run = (): void => {
      ledger.tell("started", {
        ...s,
        terminal: core<{ readonly address: string }>(
          childRun(main, space, s, process.env["PATH"] ?? "", randomUUID()),
        ).address,
        session: remoteName(space.name, topicOf(s)),
      });
    };
    if (s.kind === "deps") {
      const counted = depsStartCounted(state, planned.survey);
      remember(self, { depsStarts: { version: versionText(state.version), starts: counted } });
      run();
      continue;
    }
    tried.add(s.issue);
    const issue = issueIn(found, s.issue);
    if (issue === undefined) {
      continue;
    }
    ledger.attempted("claim", s.issue, urlIn(state, s.issue), () => {
      if (claimTried(place, issue, state.silent, isOrphan(planned, s.issue)) === "started") {
        run();
      }
    });
  }
  return tried;
};

const startedRunsOf = (started: readonly Started[]): ReadonlySet<number> =>
  new Set(started.flatMap((s) => (s.kind === "deps" ? [] : [s.issue])));

const startRuns = (found: Found, settled: Settled, planned: Plan, ledger: Ledger): Begun => {
  const { self, memory } = found;
  const { state } = settled;
  unstartableHandedBack(found, settled, planned, ledger);
  const { keptHeld, starts, held, heldUntil, weekly, left, passed } = readRoom(
    found,
    settled,
    planned,
  );
  if (held === null || held !== keptHeld) {
    remember(self, changedFrom(memory, { held }));
  }
  const tried = startsTried(
    found,
    settled,
    planned,
    held === null ? [...planned.starts, ...starts] : [],
    ledger,
  );
  const claimsFailed = ledger.failed().filter(({ step }) => step === "claim");
  const unstarted = stillUnstarted(state, planned, tried);
  const unstartedNow = new Map([
    ...unstarted,
    ...claimsFailed.flatMap(({ issue, error }) =>
      issue === null ? [] : [[issue, error] as const],
    ),
  ]);
  remember(self, changedFrom(memory, { unstarted: unstartedNow }));
  ledger.failedStill(
    [...unstarted].map(([issue, error]): FailedItem => ({
      step: "claim",
      issue,
      url: urlIn(state, issue),
      error,
    })),
  );
  const { started } = ledger.events();
  return {
    started,
    tried,
    claimFailed: claimsFailed.length > 0,
    free: Math.max(0, slotsOffered(state, planned) - startedRunsOf(started).size),
    held,
    heldUntil,
    weekly,
    left,
    passed,
  };
};

const queuePublished = (
  { place: { full }, queue: { dashboard, entries } }: Found,
  { state }: Settled,
  { survey }: Plan,
  { tried, started }: Begun,
  ledger: Ledger,
): number => {
  const readiness = readinessOf(state, survey, tried, startedRunsOf(started));
  const { posts, deletes } = queueChanges(entries, readiness);
  for (const { issue, commentId } of deletes) {
    ledger.attempted("queue", issue, urlIn(state, issue), () => {
      commentDeleted(full, commentId);
    });
  }
  let posted = false;
  for (const issue of posts) {
    ledger.attempted("queue", issue, urlIn(state, issue), () => {
      commentPosted(full, dashboard.number, readyComment(issue));
      posted = true;
    });
  }
  const rows = queueRowsOf(
    posted ? queueOf(commentsOf(full, dashboard.number)) : entries,
    readiness,
    state.issues,
  );
  const body = renderQueueBody(rows);
  if (body !== dashboard.body) {
    bodyEdited(full, dashboard.number, body);
  }
  return rows.length;
};

const updateTried = (
  { self, main, memory, move: { labelled, installed, moves: kept, due, stepFor } }: Found,
  { state: { stopping, version } }: Settled,
): Versions => {
  const { step, moves }: Stepped =
    due.kind === "update" && !stopping && installed.kind === "installed"
      ? updatedTo(due.to, main, installed, kept, stepFor)
      : { step: due, moves: kept };
  if (!stopping) {
    remember(self, changedFrom(memory, { moves: step.kind === "current" ? NO_MOVES : moves }));
  }
  return {
    version: versionText(version),
    needs: !stopping && step.kind === "held" ? { version: step.needs, why: step.why } : null,
    movesTo: !stopping && step.kind === "move" ? step.to : null,
    moved:
      labelled !== null && isAbove(version.version, labelled.version)
        ? { from: labelled.version, to: version.version }
        : null,
  };
};

type Working = {
  readonly going: readonly Going[];
  readonly waitedFor: readonly Going[];
  readonly stop: Stop | null;
  readonly working: readonly (Going | Started)[];
  readonly allRuns: ReadonlySet<number>;
  readonly runElsewhere: ReadonlySet<number>;
  readonly hasFree: boolean;
};

const workingNow = (
  { heartbeats }: Found,
  { state, unfinished }: Settled,
  { survey }: Plan,
  { started, free, heldUntil }: Begun,
): Working => {
  const goingOf = (terminal: DriveTerminal): Going => ({
    ...listingIn(state, terminal),
    status: terminal.status ?? "none",
  });
  const going = survey.judged
    .filter((j) => j.outcome === "going")
    .map(({ terminal }) => goingOf(terminal));
  const waitedFor = [...going, ...unfinished.map(goingOf)];
  const working = [...going, ...started];
  const runElsewhere = runElsewhereOf(heartbeats, state.login);
  return {
    going,
    waitedFor,
    stop: !state.stopping
      ? null
      : state.terminals.length === 0
        ? { kind: "stopped" }
        : { kind: "stopping", waitsFor: waitsForOf(waitedFor) },
    working,
    allRuns: new Set([
      ...working.flatMap(({ issue }) => (issue === null ? [] : [issue])),
      ...runElsewhere,
    ]),
    runElsewhere,
    hasFree: free > 0 && heldUntil === null,
  };
};

const dashboardBodyOf = (
  { issues, place, heartbeats, missingHere, queue }: Found,
  { state }: Settled,
  { survey }: Plan,
  { started }: Begun,
  { stop, allRuns, runElsewhere, hasFree }: Working,
  needs: Versions["needs"],
  queued: number,
  merged: readonly Merged[],
): string => {
  const afterStarts = withStarted(sharedSurveyOf(state), startedRunsOf(started));
  const candidates = sharedCandidatesOf(state, afterStarts);
  const machines = machinesOf(heartbeats, {
    commentId: place.announcer.own.id,
    login: state.login,
    version: state.version,
    needs,
    stop,
    missingSkills: missingHere,
  });
  return renderDashboardBody(
    snapshotOf(
      issues.filter((issue) => !issue.dashboard),
      startWaitOf(
        state.others.length > 0 || hasFree,
        state.depsLocked,
        runWaitsOf(state, afterStarts, candidates, allRuns),
      ),
      skillWaitsOf(candidates, state.skills, machines),
      holdingOf(state, survey, sharedCandidatesOf(state, survey), runElsewhere),
      holdWaits(state.issues),
      merged.map((pr) => ({ number: pr.number, title: pr.title, url: pr.url })),
      markWaitsOf(issues),
      { count: queued, number: queue.dashboard.number },
      machines,
    ),
  );
};

const publishTick = (
  found: Found,
  settled: Settled,
  planned: Plan,
  begun: Begun,
  ledger: Ledger,
): GoodReport => {
  const { place, dashboard, missingHere } = found;
  const { state } = settled;
  const { survey } = planned;
  const { free, held, claimFailed, left } = begun;
  const { runs, nowMs: now } = state;
  const queued = queuePublished(found, settled, planned, begun, ledger);
  const versions = updateTried(found, settled);
  const since = new Date(now - MERGED_WINDOW_MS).toISOString();
  const merged = mergedSince(found.branch, since);
  const present = workingNow(found, settled, planned, begun);
  const { going, waitedFor, stop, working, allRuns, runElsewhere, hasFree } = present;
  const { needs } = versions;
  const body = dashboardBodyOf(found, settled, planned, begun, present, needs, queued, merged);
  if (body !== dashboard.body) {
    bodyEdited(place.full, dashboard.number, body);
  }
  const heartbeatBody = renderHeartbeat({
    login: state.login,
    version: state.version,
    needs,
    stop,
    runs,
    free,
    heldUntil: begun.heldUntil,
    weekly: begun.weekly,
    passed: begun.passed,
    missingSkills: missingHere,
    going: working.map((t) => ({ kind: t.kind, issue: t.issue, url: t.url })),
    updatedAtIso: new Date(now).toISOString(),
  });
  commentEdited(place.full, place.announcer.own.id, heartbeatBody);
  const { started, ...events } = ledger.events();
  const startedRuns = startedRunsOf(started);
  const afterStarts = withStarted(survey, startedRuns);
  return {
    ...versions,
    ...events,
    failed: ledger.failed(),
    holding:
      stop?.kind !== "stopping" && survey.free > startedRuns.size
        ? holdingOf(state, survey, startableIssuesOf(state, survey), runElsewhere)
        : [],
    missingSkills: stop === null ? survey.missingSkills : [],
    marks: stop === null ? markWaitsOf(found.issues) : null,
    dashboard: { number: dashboard.number, url: dashboard.url },
    ...endingOf({
      runs,
      free,
      startWait: startWaitOf(
        hasFree,
        survey.deps === "going" || started.some(({ kind }) => kind === "deps"),
        runWaitsOf(state, afterStarts, startableIssuesOf(state, afterStarts), allRuns),
      ),
      stop,
      held,
      idle: planned.idle,
      claimFailed,
      going,
      waitedFor,
      started,
      left,
      digest: { since, merged, waits: waitsOf(state, survey) },
    }),
  };
};

const tick = (self: string, drive: Drive): GoodReport | FailedTick => {
  const ledger = newLedger();
  try {
    const found = readTick(self, drive);
    const settled = settleRuns(found, ledger);
    const planned = plan(settled.state);
    const begun = startRuns(found, settled, planned, ledger);
    return publishTick(found, settled, planned, begun, ledger);
  } catch (error) {
    if (error instanceof Halt) {
      throw error;
    }
    return {
      status: "failed",
      error: messageOf(error),
      events: ledger.events(),
      failed: ledger.failed(),
    };
  }
};

const failingReport = (
  self: string,
  memory: Memory,
  { error, events, failed }: FailedTick,
  beganMs: number,
): FailingReport => {
  const { status, failing } = failingStep(memory.failing, { beganMs, endedMs: Date.now(), error });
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
  remember(self, { failing });
  return report;
};

const tickReport = (self: string, drive: Drive): Report => {
  const beganMs = Date.now();
  const result = tick(self, drive);
  if (result.status === "failed") {
    return failingReport(self, drive.memory, result, beganMs);
  }
  remember(self, changedFrom(drive.memory, { failing: null }));
  return result;
};

const NONE_SHOWN = "none";

const tellingOf = (shown: string | null, key: string | null): Telling => {
  if (shown === null) {
    return "first";
  }
  if (key === null || shown === key) {
    return "events";
  }
  return shown === NONE_SHOWN ? "first" : "full";
};

const toldLine = (self: string, { shown }: Memory, report: Report): string => {
  const key = report.status === "failing" || report.movesTo !== null ? null : reportKeyOf(report);
  const now = key ?? shown ?? NONE_SHOWN;
  remember(self, {
    ...(now === shown ? {} : { shown: now }),
    ...(report.status !== "failing" && report.moved !== null ? { plugin } : {}),
  });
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

const awaitTick = (self: string, memory: Memory, heldWakes: boolean): WokeBy => {
  const began = Date.now();
  const held = heldWakes ? memory.held : null;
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
  remember(self, { moves: failed }, nobody());
  return failed;
};

const newerCopy = (self: string, { main, memory }: Drive): Copy | null => {
  const copies = candidatesOf(
    { version: ownVersion(plugin).version, dir: plugin },
    labelledOf(memory),
    installedCopy(plugin, main),
    memory.moves,
    Date.now(),
  );
  let { moves } = memory;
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
  comeFailedNow(self, driveOf(self, nobody()).memory.moves, version, saidBy(result));
  return statusLine({ status: "failing", report: "" });
};

const lastTick = (self: string, report: Report & { readonly status: "stopped" }): string => {
  if (stopAsked(self)) {
    remember(self, { stop: "stopped", role: null });
    throw new Halt("stopped", "", reportText(report, "full"));
  }
  remember(self, { shown: null, ...(report.moved === null ? {} : { plugin }) });
  return statusLine({ status: "idle", report: reportText(report, "events") });
};

const ticks = (self: string, first: Memory): string => {
  let memory = first;
  for (;;) {
    const fresh = memory.shown === null;
    const by = fresh ? null : awaitTick(self, memory, memory.failing === null);
    const news = by === "news" || (by === "held" && memory.held?.reason === "usage");
    const drive = driveOf(self);
    const report = tickReport(self, drive);
    if (report.status === "stopped") {
      return lastTick(self, report);
    }
    const moving = report.status !== "failing" && report.movesTo !== null;
    const changed =
      report.status !== "failing" &&
      !moving &&
      (news || reportKeyOf(report) !== drive.memory.shown);
    if (fresh || changed || hasEvents(report)) {
      return toldLine(self, drive.memory, report);
    }
    if (moving) {
      return statusLine({ status: report.status, report: "" });
    }
    memory = driveOf(self, nobody()).memory;
  }
};

const serve = (args: readonly string[]): string => {
  if (args.length > 0) {
    throw new UsageError("serve takes no argument");
  }
  const self = selfOf();
  const drive = driveOf(self, nobody());
  const newer = newerCopy(self, drive);
  return newer === null ? ticks(self, drive.memory) : servedBy(self, newer);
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

const LABEL_TRIES = 60;

const LABEL_TRY_MS = 500;

const labelAwaited = (self: string): void => {
  for (let tries = 0; tries < LABEL_TRIES && labelsNow(self)[ROLE_LABEL] !== "drive"; tries += 1) {
    pause(LABEL_TRY_MS);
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
    if (command === "serve" && error.reason !== "not-drive") {
      run(["hc", "label", "--json", selfOf(), ...labelsOf({ failing: null, shown: null })]);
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
