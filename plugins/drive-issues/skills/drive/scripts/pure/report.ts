import { createHash } from "node:crypto";
import type { MacSleep } from "../../../../scripts/pmset.ts";
import type { AgentState } from "./drive-terminal.ts";
import type { Percent } from "../../../../scripts/pure/room.ts";
import { DRIVE_MARKER } from "../../../../scripts/pure/drive-comments.ts";
import { SETTINGS_PATH } from "../../../../scripts/pure/drive-settings.ts";
import { MARK_LABEL } from "../../../../scripts/pure/issue-set.ts";
import { DEPS_TRIES } from "../../../../scripts/pure/deps-dashboard.ts";
import { waitsForOf, type Needs, type Stop } from "./dashboard.ts";
import type { LeftIssue } from "./deal.ts";
import { DEPS_COMMAND, POLL_SECONDS, type DriveTerminal, type Start } from "./herdr.ts";
import type { KeptOut, MarkWaits } from "./marks.ts";
import { FAILING_LIMIT_MS, type HeldLine } from "./memory.ts";
import { MOVE_RETRY_MS } from "./move.ts";
import type { AmbiguousIssue, Holding, MissingSkill, PrRef, StartWait, Wait } from "./pick.ts";
import type { ReturnOutcome } from "./return-comment.ts";

export type Listing = {
  readonly kind: DriveTerminal["kind"];
  readonly issue: number | null;
  readonly url: string | null;
  readonly skill: string | null;
  readonly terminal: string;
};

export type Started = Start & { readonly terminal: string; readonly session: string };

export type Returned = Listing & { readonly outcome: ReturnOutcome };

export type Going = Listing & { readonly status: AgentState | "none" };

export type Merged = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly closes: readonly string[];
};

export type Digest = {
  readonly since: string;
  readonly merged: readonly Merged[];
  readonly waits: readonly Wait[];
};

export type HeldWhy =
  | {
      readonly reason: "usage";
      readonly until: string;
      readonly fiveHour: Percent | null;
      readonly sevenDay: Percent;
    }
  | { readonly reason: "unread"; readonly until: string };

type Shown = { readonly number: number; readonly url: string };

export type LetGoNews = {
  readonly url: string | null;
  readonly error: string | null;
  readonly prs: readonly string[];
  readonly branches: readonly string[];
  readonly worktrees: readonly string[];
  readonly found: readonly string[];
};

type Events = {
  readonly closed: readonly Listing[];
  readonly returned: readonly Returned[];
  readonly superseded: readonly Listing[];
  readonly cut: readonly Listing[];
  readonly ambiguous: readonly AmbiguousIssue[];
  readonly letGo: readonly LetGoNews[];
};

export type FailedStep =
  | "unmark"
  | "labels"
  | "close"
  | "return"
  | "release"
  | "ambiguous"
  | "cleanup"
  | "claim"
  | "queue";

export type FailedItem = {
  readonly step: FailedStep;
  readonly issue: number | null;
  readonly url: string | null;
  readonly error: string;
};

type Failures = { readonly failed: readonly FailedItem[] };

export type Versions = {
  readonly version: string;
  readonly needs: Needs | null;
  readonly movesTo: string | null;
  readonly moved: { readonly from: string; readonly to: string } | null;
};

type FreeSlots = { readonly free: number; readonly startWait: StartWait | null };

type Told = Failures &
  Versions &
  Events & {
    readonly holding: readonly Holding[];
    readonly missingSkills: readonly MissingSkill[];
    readonly marks: MarkWaits | null;
    readonly dashboard: Shown;
  };

export type Ending =
  | ({
      readonly status: "going";
      readonly runs: number;
      readonly started: readonly Started[];
      readonly left: readonly LeftIssue[];
      readonly going: readonly Going[];
    } & FreeSlots)
  | ({
      readonly status: "waiting";
      readonly runs: number;
      readonly left: readonly LeftIssue[];
    } & FreeSlots)
  | ({
      readonly status: "held";
      readonly runs: number;
      readonly keep: number;
      readonly going: readonly Going[];
    } & HeldWhy)
  | ({
      readonly status: "idle";
      readonly runs: number;
      readonly started: readonly [];
      readonly digest: Digest;
    } & FreeSlots)
  | { readonly status: "stopping"; readonly going: readonly Going[] }
  | { readonly status: "stopped"; readonly digest: Digest };

export type GoodReport = Told & Ending;

const heldWhyOf = (held: HeldLine): HeldWhy =>
  held.reason === "usage"
    ? {
        reason: held.reason,
        until: held.until,
        fiveHour: held.fiveHour,
        sevenDay: held.sevenDay,
      }
    : { reason: held.reason, until: held.until };

export const endingOf = (tick: {
  readonly runs: number;
  readonly free: number;
  readonly startWait: StartWait | null;
  readonly stop: Stop | null;
  readonly held: HeldLine | null;
  readonly idle: boolean;
  readonly claimFailed: boolean;
  readonly going: readonly Going[];
  readonly waitedFor: readonly Going[];
  readonly started: readonly Started[];
  readonly left: readonly LeftIssue[];
  readonly digest: Digest;
}): Ending => {
  const { runs, free, startWait, stop, held, going, started, left, digest } = tick;
  if (stop !== null) {
    return stop.kind === "stopped"
      ? { status: "stopped", digest }
      : { status: "stopping", going: tick.waitedFor };
  }
  if (held !== null) {
    return { status: "held", runs, keep: held.keep, ...heldWhyOf(held), going };
  }
  if (going.length === 0 && started.length === 0 && left.length > 0 && !tick.claimFailed) {
    return { status: "waiting", runs, free, startWait, left };
  }
  return tick.idle
    ? { status: "idle", runs, free, startWait, started: [], digest }
    : { status: "going", runs, free, startWait, started, left, going };
};

export type TickEvents = { readonly started: readonly Started[] } & Events;

export type FailingReport = {
  readonly status: "failing";
  readonly since: string;
  readonly stopsAt: string;
  readonly error: string;
} & Failures &
  TickEvents;

export type Report = GoodReport | FailingReport;

const statedOf = (report: GoodReport): Readonly<Record<string, unknown>> => {
  switch (report.status) {
    case "going":
    case "waiting":
      return { status: report.status, left: report.left };
    case "held":
      return {
        status: report.status,
        reason: report.reason,
        keep: report.keep,
        until: report.reason === "usage" ? report.until : null,
      };
    case "idle":
      return {
        status: report.status,
        merged: report.digest.merged,
        waits: report.digest.waits,
      };
    case "stopping":
      return { status: report.status, waitsFor: waitsForOf(report.going) };
    case "stopped":
      return { status: report.status };
  }
};

const urlsOf = (issues: readonly { readonly url: string }[]): readonly string[] =>
  issues.map(({ url }) => url);

const startWaitStated = (wait: StartWait): unknown =>
  wait.on === "deps"
    ? wait.on
    : wait.waits.map(({ issues, runs }) => ({ issues: urlsOf(issues), runs: urlsOf(runs) }));

const bySkill = (
  missing: readonly MissingSkill[],
): readonly { readonly skill: string; readonly issues: readonly string[] }[] =>
  [...Map.groupBy(missing, ({ skill }) => skill)].map(
    ([skill, issues]: readonly [string, readonly MissingSkill[]]) => ({
      skill,
      issues: urlsOf(issues),
    }),
  );

type FailedPair = Pick<FailedItem, "step" | "issue">;

const byIssueAndStep = (a: FailedPair, b: FailedPair): number =>
  (a.issue ?? 0) - (b.issue ?? 0) || (a.step < b.step ? -1 : a.step > b.step ? 1 : 0);

const marksWait = (report: GoodReport): report is GoodReport & { readonly marks: MarkWaits } =>
  report.marks !== null && (report.marks.unmarked > 0 || report.marks.keptOut.length > 0);

const stateOf = (report: GoodReport): unknown => ({
  ...statedOf(report),
  ...(report.needs === null ? {} : { needs: report.needs }),
  ...("startWait" in report && report.startWait !== null
    ? { startWait: startWaitStated(report.startWait) }
    : {}),
  ...(report.holding.length === 0
    ? {}
    : {
        holding: report.holding.map(({ url, labels, assignees, blocks }) => ({
          url,
          labels,
          assignees,
          blocks: urlsOf(blocks),
        })),
      }),
  ...(report.missingSkills.length === 0 ? {} : { missingSkills: bySkill(report.missingSkills) }),
  ...(marksWait(report)
    ? { marks: { unmarked: report.marks.unmarked > 0, keptOut: urlsOf(report.marks.keptOut) } }
    : {}),
  failed: report.failed
    .map(({ step, issue }): FailedPair => ({ step, issue }))
    .toSorted(byIssueAndStep),
});

export const reportKeyOf = (report: GoodReport): string =>
  createHash("sha256")
    .update(JSON.stringify(stateOf(report)))
    .digest("hex");

export const hasEvents = (report: Report): boolean => eventLines(report).length > 0;

export type Telling = "first" | "full" | "events";

const quoted = (text: string): string => JSON.stringify(text);

const AND = new Intl.ListFormat("en");

const onIssue = (listing: Pick<Listing, "url" | "issue">): string =>
  listing.url !== null
    ? ` on ${listing.url}`
    : listing.issue !== null
      ? ` on #${listing.issue}`
      : "";

const OUTCOMES: Readonly<Record<ReturnOutcome, string>> = {
  asks: "the run asked a question",
  error: "the run stopped on an error",
  ended: "the run ended with its issue still open",
  exited: "the run's Claude Code exited",
};

const startedLine = (started: Started): string =>
  `- Started ${started.kind === "deps" ? DEPS_COMMAND : `/${started.skill}`}${onIssue(started)} as ${quoted(started.session)} in the Claude app.`;

const closedNameOf = ({ kind, skill }: Listing): string => {
  if (kind === "deps") {
    return DEPS_COMMAND;
  }
  return skill === null ? "The run" : `/${skill}`;
};

const closedLine = (closed: Listing): string =>
  `- ${closedNameOf(closed)}${onIssue(closed)} finished, and its tab is closed.`;

const returnedLine = (returned: Returned): string =>
  [
    `- Handed back the run${onIssue(returned)} with the label ask: ${OUTCOMES[returned.outcome]}.`,
    `  Read the ${DRIVE_MARKER} comment on it, update the issue and remove ask to give it back to the drives.`,
  ].join("\n");

const supersededLine = (superseded: Listing): string =>
  `- Closed the tab${onIssue(superseded)} because another machine or a person holds that issue now, or another machine is taking it over.`;

const cutLine = (cut: Listing): string =>
  `- The run${onIssue(cut)} cut the issue into planned issues. They are its sub-issues, and it starts again once they are merged.`;

const ambiguousLine = ({ url, labels }: AmbiguousIssue): string =>
  [
    `- Handed back ${url} with the label ask: it carries ${AND.format(labels.map(quoted))}, and only one label may pick its skill.`,
    "  Keep one of them, remove the others and then ask, to give it back to the drives.",
  ].join("\n");

const removedOf = (news: LetGoNews): readonly string[] => [
  ...news.prs.map((url) => `  Closed its pull request ${url}`),
  ...news.branches.map((branch) => `  Deleted its branch ${quoted(branch)}.`),
  ...news.worktrees.map((path) => `  Removed its worktree ${quoted(path)}.`),
  ...news.found.map(
    (path) =>
      `  Left the worktree ${quoted(path)}, which changed after that run started. It may belong to another run: look at it yourself.`,
  ),
];

const letGoLine = (news: LetGoNews, stopped: boolean): string => {
  const run = `the run${news.url === null ? "" : ` on ${news.url}`} that another machine took over`;
  return [
    news.error === null
      ? `- Cleaned up ${run}.`
      : `- Could not finish cleaning up ${run}, and ${stopped ? "a new drive tries again" : "the drive tries again at every tick"}: ${quoted(news.error)}.`,
    ...removedOf(news),
  ].join("\n");
};

const leftLine = (left: LeftIssue): string =>
  `- Left ${left.url} to the member ${quoted(left.to)}, who has more weekly usage to spare.`;

const FAILED_STEPS: Readonly<Record<FailedStep, string>> = {
  unmark: "take driving off",
  labels: "repair the labels of",
  close: "close the tab on",
  return: "hand back the run on",
  release: "give back",
  ambiguous: "hand back",
  cleanup: "clean up after the lost run on",
  claim: "start a run on",
  queue: "keep the wait of",
};

const againOf = (step: FailedStep): string =>
  step === "claim" ? "whenever it can start a run" : "at every tick";

const failedLine = ({ step, issue, url, error }: FailedItem, stopped: boolean): string =>
  `- Could not ${FAILED_STEPS[step]} ${url ?? (issue === null ? "no issue" : `#${issue}`)} this time, and ${stopped ? "a new drive tries again" : `the drive tries again ${againOf(step)}`}: ${quoted(error)}.`;

const movedLines = (report: Report): readonly string[] =>
  report.status === "failing" || report.moved === null
    ? []
    : [`The drive moved from plugin ${report.moved.from} to ${report.moved.to}. Its runs go on.`];

const eventLines = (report: Report): readonly string[] => [
  ...movedLines(report),
  ...("started" in report ? report.started.map(startedLine) : []),
  ...report.closed.map(closedLine),
  ...report.returned.map(returnedLine),
  ...report.superseded.map(supersededLine),
  ...report.cut.map(cutLine),
  ...report.ambiguous.map(ambiguousLine),
  ...report.letGo.map((news) => letGoLine(news, report.status === "stopped")),
];

export const localTimeOf = (iso: string): string => `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;

const runsOf = (listings: readonly Pick<Listing, "kind">[]): number =>
  listings.filter((listing) => listing.kind !== "deps").length;

const heldLines = (report: Report & { readonly status: "held" }): readonly string[] => [
  `No run starts until ${localTimeOf(report.until)}.`,
  report.reason === "unread"
    ? "The usage could not be read."
    : report.fiveHour === null
      ? `The 7-day usage window is at ${report.sevenDay.usedPercent}% used, and the drive keeps ${report.keep}% of it unused.`
      : `The 5-hour usage window is at ${report.fiveHour.usedPercent}% used and the 7-day one at ${report.sevenDay.usedPercent}%, and the drive keeps 20% of the 5-hour window and ${report.keep}% of the 7-day one unused.`,
  ...(report.going.length > 0 ? ["The runs going go on."] : []),
];

const stoppingLines = (report: Report & { readonly status: "stopping" }): readonly string[] => [
  "The drive is stopping and starts nothing more.",
  ...(report.going.length === 0
    ? ["Nothing of it works any more, and it ends at its next tick."]
    : [
        "It still waits for:",
        ...report.going
          .filter(({ kind }) => kind !== "deps")
          .toSorted((a, b) => (a.issue ?? 0) - (b.issue ?? 0))
          .map(
            ({ url, issue, terminal }) => `- ${url ?? (issue === null ? terminal : `#${issue}`)}`,
          ),
        ...(report.going.some(({ kind }) => kind === "deps") ? ["- deps"] : []),
      ]),
  "/drive-issues:drive takes the stop back.",
];

const headlineOf = (report: Report): readonly string[] => {
  switch (report.status) {
    case "going":
      return [`${runsOf([...report.going, ...report.started])} of ${report.runs} runs are going.`];
    case "waiting":
      return [
        "This drive has room for a run but started nothing: every issue it could start is left to another member.",
      ];
    case "held":
      return heldLines(report);
    case "idle":
      if (report.startWait !== null) {
        return [`0 of ${report.runs} runs are going.`];
      }
      return [
        report.needs === null && report.movesTo === null
          ? "Nothing works and nothing can start."
          : "Nothing works.",
      ];
    case "stopping":
      return stoppingLines(report);
    case "stopped":
      return [];
    case "failing":
      return [
        `The drive's ticks have failed since ${localTimeOf(report.since)}. The first error: ${quoted(report.error)}`,
        `The drive tries again every ${POLL_SECONDS / 60} minutes, and stops at ${localTimeOf(report.stopsAt)} when they still fail.`,
        "The runs going go on.",
      ];
  }
};

const behindLines = (report: Report): readonly string[] => {
  if (report.status === "failing") {
    return [];
  }
  if (report.movesTo !== null) {
    return [
      `The drive moves from plugin version ${report.version} to ${report.movesTo} next, and starts nothing before.`,
    ];
  }
  return report.needs === null
    ? []
    : [
        `The drive runs plugin version ${report.version} and starts nothing until it runs ${report.needs.version}, the newest version it knows of: ${quoted(report.needs.why)}`,
        `After a failure it tries again every ${MOVE_RETRY_MS / 60_000} minutes. You can also update the plugin on this machine yourself in /plugin, and the drive then moves to it by itself. A drive that runs from a working tree has to be closed and started again from an installed plugin.`,
      ];
};

const prLine = (pr: PrRef): string =>
  `  Its pull request ${pr.url} is ${pr.state.toLowerCase()}${pr.draft ? ", as a draft" : ""}.`;

const unlabelledLines = (issues: readonly string[]): readonly string[] =>
  issues.length === 0
    ? []
    : [
        `  These only miss a label that picks their skill, and one you add by hand frees them too: ${issues.join(" ")}`,
      ];

const waitLines = (wait: Wait): readonly string[] => {
  switch (wait.why) {
    case "unjudged":
      return [
        `- deps tried ${DEPS_TRIES} times to judge each of these and failed: ${wait.issues.join(" ")}`,
        "  The drive starts none of them until deps has judged it, and tries an issue again once it is edited. You can also run /drive-issues:deps yourself.",
        ...unlabelledLines(wait.unlabelled),
      ];
    case "unread":
      return [
        `- The drive started deps ${DEPS_TRIES} times or more for each of these and still reads them as not judged: ${wait.issues.join(" ")}`,
        `  This drive runs plugin version ${wait.drive}. The last deps run that finished ran plugin version ${wait.deps ?? "unknown"}.`,
        wait.drive === wait.deps
          ? "  Run /drive-issues:deps yourself to see why."
          : "  Two versions can read one text differently. Update the plugin on each machine that runs an older one, and its drive moves to it by itself.",
        "  The drive starts none of them until it reads them as judged, and tries an issue again once it is edited.",
        ...unlabelledLines(wait.unlabelled),
      ];
    case "hold":
      return [`- ${wait.url} holds back ${wait.blocks.join(" ")}`, "  Answer it and close it."];
    case "taken":
      return [
        `- No drive runs ${wait.url} because it is labelled doing and unassigned, assigned to you, or announced by another machine.`,
        ...wait.prs.map(prLine),
        "  Finish or close the work, or take yourself and doing off the issue to give it to the drives. When a Machine: comment on the dashboard says Taking over: with its number, another machine is taking it over: leave it, or delete that comment when its machine is gone for good.",
      ];
  }
};

const mergedLines = (merged: Merged): readonly string[] => [
  `- ${merged.url} ${quoted(merged.title)}`,
  ...(merged.closes.length > 0 ? [`  It closes ${merged.closes.join(" ")}`] : []),
];

const quotedOr = (none: string, texts: readonly string[]): string =>
  texts.map(quoted).join(", ") || none;

const TO_DO: Readonly<
  Record<Holding["next"], { readonly you: string; readonly others: (who: string) => string }>
> = {
  answer: {
    you: "Answer the question on it and remove ask.",
    others: (who) => `It waits on ${who} to answer the question on it and remove ask.`,
  },
  "answer-and-finish": {
    you: "Answer the question on it, remove ask, and finish or close the work.",
    others: (who) =>
      `It waits on ${who} to answer the question on it, remove ask, and finish or close the work.`,
  },
  unlabel: {
    you: "A label on it, such as decision, keeps every drive off it. Settle it and take that label off, or close the issue.",
    others: (who) =>
      `A label on it, such as decision, keeps every drive off it. It waits on ${who} to settle it and take that label off, or to close the issue.`,
  },
  mark: {
    you: `No drive takes it up again, because it carries no ${MARK_LABEL} or its author has no write access. Put ${MARK_LABEL} on it, take driving and the account off it, or close it.`,
    others: (who) =>
      `No drive takes it up again, because it carries no ${MARK_LABEL} or its author has no write access. It waits on ${who} to put ${MARK_LABEL} on it, take driving and the account off it, or close it.`,
  },
  finish: {
    you: "Finish or close the work, or take yourself and doing off the issue to give it to the drives.",
    others: (who) => `It waits on ${who} to finish or close the work.`,
  },
};

const holdingLines = (holding: readonly Holding[]): readonly string[] =>
  holding.length === 0
    ? []
    : [
        "Each of these holds back issues that could otherwise start, because their changes are likely to conflict, and no drive runs it:",
        ...holding.flatMap(({ url, labels, assignees, waitsOn, next, blocks }) => [
          `- ${url} holds back ${blocks.length}: ${urlsOf(blocks).join(" ")}`,
          `  Labels: ${quotedOr("none", labels)}. Assigned to: ${quotedOr("nobody", assignees)}.`,
          `  ${waitsOn.length === 0 ? TO_DO[next].you : TO_DO[next].others(waitsOn.map(quoted).join(", "))}`,
        ]),
      ];

const missingLines = (missing: readonly MissingSkill[]): readonly string[] =>
  bySkill(missing).flatMap(({ skill, issues }) => [
    `- This machine does not have the skill ${quoted(skill)}, so the drive leaves to a machine that has it: ${issues.join(" ")}`,
    "  Install it here, and this drive starts such issues too.",
  ]);

const keptOutLines = ({ url, author }: KeptOut): readonly string[] => [
  `- ${url} carries ${MARK_LABEL}, but ${author === null ? "its author's account is gone" : `its author ${quoted(author)} has no write access to this repository`}, so no drive starts it.`,
  "  Read it, and file an issue of your own when you want it done.",
];

const markLines = ({ unmarked, keptOut }: MarkWaits): readonly string[] => [
  ...(unmarked === 0
    ? []
    : [
        `${unmarked} open ${unmarked === 1 ? "issue carries" : "issues carry"} no ${MARK_LABEL}, so no drive starts ${unmarked === 1 ? "it" : "them"}. Put the label ${MARK_LABEL} on an issue to let a drive start it.`,
      ]),
  ...keptOut.flatMap(keptOutLines),
];

const startWaitLines = (report: Report): readonly string[] => {
  if (!("startWait" in report) || report.startWait === null) {
    return [];
  }
  const free = `${report.free} of ${report.runs} runs ${report.free === 1 ? "is" : "are"} free.`;
  return report.startWait.on === "deps"
    ? [`${free} The drive waits for deps, which is running, and picks issues once it has ended.`]
    : [
        `${free} These issues wait for a running one, because their changes are likely to conflict:`,
        ...report.startWait.waits.map(
          ({ issues, runs }) =>
            `- ${urlsOf(issues).join(" ")} ${issues.length === 1 ? "waits" : "wait"} for ${urlsOf(runs).join(" ")} which ${runs.length === 1 ? "is" : "are"} running.`,
        ),
      ];
};

const digestLines = (digest: Digest, othersWait: boolean): readonly string[] => [
  ...(digest.merged.length > 0
    ? ["Merged in the last 24 hours:", ...digest.merged.flatMap(mergedLines)]
    : []),
  ...(digest.waits.length > 0
    ? ["Waits on you:", ...digest.waits.flatMap(waitLines)]
    : othersWait
      ? []
      : ["Nothing waits on you."]),
];

export const reportText = (report: Report, telling: Telling): string => {
  const events = eventLines(report);
  if (telling === "events") {
    return events.join("\n");
  }
  const left =
    report.status === "going" || report.status === "waiting" ? report.left.map(leftLine) : [];
  const holding = report.status === "failing" ? [] : holdingLines(report.holding);
  const missing = report.status === "failing" ? [] : missingLines(report.missingSkills);
  const marks = report.status !== "failing" && marksWait(report) ? markLines(report.marks) : [];
  const digest =
    "digest" in report
      ? digestLines(
          report.digest,
          report.holding.length > 0 || report.missingSkills.length > 0 || marks.length > 0,
        )
      : [];
  const ticksOn =
    report.status === "idle"
      ? [`The drive goes on with a tick every ${POLL_SECONDS / 60} minutes.`]
      : [];
  const dashboard =
    report.status !== "failing" && (telling === "first" || "digest" in report)
      ? [`Dashboard: ${report.dashboard.url}`]
      : [];
  return [
    ...headlineOf(report),
    ...behindLines(report),
    ...events,
    ...report.failed.map((item) => failedLine(item, report.status === "stopped")),
    ...left,
    ...startWaitLines(report),
    ...holding,
    ...missing,
    ...marks,
    ...digest,
    ...ticksOn,
    ...dashboard,
  ].join("\n");
};

export type StartReport =
  | {
      readonly status: "started" | "restarted";
      readonly terminal: string;
      readonly tab: string;
      readonly runs: number;
      readonly keep: number;
    }
  | {
      readonly status: "running";
      readonly terminal: string;
      readonly space: string | null;
      readonly runs: number;
      readonly keep: number;
      readonly tookBack: boolean;
      readonly woken: boolean;
    };

const fenced = (command: string): string => ["```bash", command, "```"].join("\n");

const macLines = (mac: MacSleep | null): readonly string[] => [
  ...(mac === null ? ["Keep this machine awake while the drive runs."] : []),
  ...(mac?.power === "battery" ? ["Connect the power and keep it connected."] : []),
  ...(mac !== null && mac.sleep > 0
    ? [
        `This Mac sleeps after ${mac.sleep} minutes on AC power, and a sleeping Mac stops the drive. Run this in your own terminal:`,
        fenced("sudo pmset -c sleep 0"),
        "Once the drive has stopped or its tab is closed, this puts the setting back:",
        fenced(`sudo pmset -c sleep ${mac.sleep}`),
      ]
    : []),
  "While the drive runs, keep the machine online, the lid open and Herdr.app open.",
  "Closing a run's tab gives its issue back: the drive takes your account and driving off it, unless another machine is taking it over or a person took it by hand. Closing the drive's tab ends its runs. /drive-issues:drive stop lets them finish and then ends the drive.",
];

const changesOf = (start: StartReport & { readonly status: "running" }): string =>
  [
    ...(start.tookBack ? ["It was stopping, and now it goes on."] : []),
    ...(start.woken ? ["It had stopped ticking, and now it ticks again."] : []),
  ].join(" ") || "Nothing else changed.";

const startLines = (start: StartReport): readonly string[] =>
  start.status === "running"
    ? [
        `A drive of this clone already runs in terminal ${start.terminal}${start.space === null ? "" : ` of the space ${quoted(start.space)}`}, now with ${start.runs} runs at once and ${start.keep}% of the 7-day usage window kept unused. ${changesOf(start)}`,
      ]
    : [
        `The drive runs in the tab ${start.tab}, terminal ${start.terminal}, with ${start.runs} runs at once.`,
        `It starts anything only while 20% of the 5-hour usage window and ${start.keep}% of the 7-day one stay unused, and by the 7-day window alone on a plan with no 5-hour limit.`,
        "It prints its reports in that tab, in English, and the drive-dashboard issue on GitHub shows what goes on. /drive-issues:drive stop ends it.",
        ...(start.status === "restarted"
          ? [
              "A drive terminal of this clone was there, but its program had ended, so it was ended with its runs. The new drive takes over the issues assigned to this account and labelled driving.",
            ]
          : []),
      ];

export const startText = (start: StartReport, mac: MacSleep | null): string =>
  [...startLines(start), ...macLines(mac)].join("\n\n");

export type StopReport =
  | { readonly status: "none" }
  | {
      readonly status: "stopping";
      readonly waitsFor: readonly string[];
      readonly ticks: boolean;
    };

export const stopText = (report: StopReport): string =>
  report.status === "none"
    ? "No drive of this clone runs, so there is nothing to stop."
    : [
        "The drive of this clone is stopping. From now on it starts neither a run nor deps.",
        report.waitsFor.length === 0
          ? "Nothing of it works, so it ends without waiting for anything."
          : `It ends once these are done: ${report.waitsFor.join(", ")}.`,
        report.ticks
          ? `It sees the stop at its next tick, within about ${POLL_SECONDS / 60} minutes.`
          : "It runs no tick now. Type something in its tab and press Enter so that it sees the stop.",
        "/drive-issues:drive takes the stop back.",
      ].join("\n");

export type StopReason =
  | "not-in-herdr"
  | "not-a-clone"
  | "gh-auth"
  | "not-drive"
  | "settings"
  | "herdr"
  | "failing"
  | "stopped"
  | "occupied";

export type Subcommand = "start" | "stop" | "serve" | "up" | "loop";

export const STOP_MEANINGS: Readonly<Record<StopReason, string>> = {
  "not-in-herdr": "this session does not run inside a terminal of a Herdr.app space",
  "not-a-clone": "this session does not run inside a git clone",
  "gh-auth": "gh is not logged in, and gh auth login logs in",
  "not-drive": "serve ran outside the drive terminal",
  settings: `${SETTINGS_PATH} on the default branch is missing or has no skills list, or its exclude-labels, settled-files, skills or runs cannot be read`,
  herdr: "Herdr.app or herdr-core refused a step, or Herdr.app is not running",
  failing: `its ticks have failed for ${FAILING_LIMIT_MS / 60_000} minutes`,
  stopped: "it was asked to stop, and none of its runs is left",
  occupied:
    "another program runs in the tab of a drive that has ended, and a new drive would end it",
};

const TICK_AGAIN =
  "Fix it, then run /drive-issues:drive, or type something in the drive's tab and press Enter, so that it ticks again.";

const FIXES: Readonly<Record<Subcommand, string>> = {
  start: "Fix it and run /drive-issues:drive again.",
  stop: "Fix it and run /drive-issues:drive stop again.",
  serve: TICK_AGAIN,
  up: TICK_AGAIN,
  loop: TICK_AGAIN,
};

const remedyOf = (reason: StopReason, during: Subcommand): string => {
  switch (reason) {
    case "not-drive":
      return "Start the drive with /drive-issues:drive: serve runs only in its tab.";
    case "stopped":
      return "/drive-issues:drive starts a new drive. Nothing typed in this tab starts a tick again, and you can close the tab.";
    case "occupied":
      return "End that program or close the tab, then run /drive-issues:drive again.";
    case "settings":
      return `/drive-issues:settings sets the file up or mends it in a pull request. ${FIXES[during]}`;
    default:
      return FIXES[during];
  }
};

const OPENINGS: Readonly<Record<Subcommand, string>> = {
  start: "No drive was opened: ",
  stop: "The drive was not asked to stop: ",
  serve: "The drive stopped: ",
  up: "",
  loop: "The drive stopped: ",
};

export const stopMessage = (reason: StopReason, during: Subcommand, detail: string): string =>
  [
    `${OPENINGS[during]}${STOP_MEANINGS[reason]}.`,
    remedyOf(reason, during),
    ...(detail === "" ? [] : [`Detail: ${quoted(detail)}`]),
  ].join("\n");
