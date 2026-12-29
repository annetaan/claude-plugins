import { MARK_LABEL } from "../../../../scripts/pure/issue-set.ts";
import type { SkillEntry } from "../../../../scripts/pure/drive-settings.ts";
import { DRIVE_HEARTBEAT_PREFIX } from "../../../../scripts/pure/drive-comments.ts";
import {
  BODY_LIMIT,
  linesWithin,
  type DashboardComment,
} from "../../../../scripts/pure/dashboards.ts";
import {
  pluginVersionOf,
  versionOf,
  versionText,
  type PluginVersion,
} from "../../../../scripts/pure/version.ts";
import { sameLogin } from "./claim.ts";
import { spareOf, type Member, type Weekly } from "./deal.ts";
import type { Kind } from "./herdr.ts";
import type { KeptOut, MarkWaits } from "./marks.ts";
import { whyOf } from "./move.ts";
import { resolveSkill } from "./skills.ts";
import type { Holding, HoldWait, OpenIssue, RunWait, StartWait } from "./pick.ts";

export const HEARTBEAT_STALE_MS = 15 * 60_000;

export const MERGED_WINDOW_MS = 24 * 60 * 60_000;

export type Takeover = { readonly issue: number; readonly from: readonly string[] };

export type Announcement =
  | { readonly kind: "taking-over"; readonly issue: number; readonly from: readonly string[] }
  | { readonly kind: "giving-back"; readonly issue: number };

export type Needs = { readonly version: string; readonly why: string };

export type Stop =
  | { readonly kind: "stopping"; readonly waitsFor: readonly string[] }
  | { readonly kind: "stopped" };

export type MachineHeartbeat = {
  readonly commentId: number;
  readonly login: string;
  readonly version: PluginVersion | null;
  readonly needs: Needs | null;
  readonly stop: Stop | null;
  readonly updatedAtMs: number;
  readonly stale: boolean;
  readonly free: number;
  readonly heldUntil: string | null;
  readonly weekly: Weekly | null;
  readonly runs: ReadonlySet<number>;
  readonly passed: ReadonlyMap<number, number>;
  readonly missingSkills: readonly string[];
  readonly takingOver: Takeover | null;
  readonly givingBack: number | null;
};

export type HeartbeatInput = {
  readonly login: string;
  readonly version: PluginVersion;
  readonly needs: Needs | null;
  readonly stop: Stop | null;
  readonly runs: number;
  readonly free: number;
  readonly heldUntil: string | null;
  readonly weekly: Weekly | null;
  readonly going: readonly {
    readonly kind: Kind;
    readonly issue: number | null;
    readonly url: string | null;
  }[];
  readonly passed: ReadonlyMap<number, number>;
  readonly missingSkills: readonly string[];
  readonly updatedAtIso: string;
};

const ISSUES_LINE = "Issues: ";

const TAKING_OVER_LINE = "Taking over: ";

const TAKING_OVER = /^Taking over: #([1-9]\d*) from (.+)$/mu;

const GIVING_BACK_LINE = "Giving back: ";

const GIVING_BACK = /^Giving back: #([1-9]\d*)$/mu;

const UPDATED_LINE = "Updated: ";

const VERSION_LINE = /^Version: (.+)$/mu;

const NEEDS_LINE = /^Needs: ([\d.]+): (.+)$/mu;

const STOP_LINE =
  /^Stop: (?:stopped|stopping, waits for (nothing|(?:#[1-9]\d*|deps)(?:, (?:#[1-9]\d*|deps))*))$/mu;

const FREE_LINE = /^Runs: \d+ going, (\d+) of \d+ free$/mu;

const HELD_LINE = /^Runs: \d+ going, held until (\S+)$/mu;

const WEEKLY_LINE =
  /^Weekly: spare -?\d+\.\d{2}%\/h, used (\d+)%, resets (\d{4}-\d{2}-\d{2}T[\d:.]+Z), keep (\d+) \(read (\d{4}-\d{2}-\d{2}T[\d:.]+Z)\)$/mu;

const PASSED_LINE = "Left to others: ";

const MISSING_LINE = /^Missing skills: (.+)$/mu;

const SINCE_ISSUE = /#([1-9]\d*) \(since (\d{4}-\d{2}-\d{2}T[\d:.]+Z)\)/gu;

const needsOf = (body: string): Needs | null => {
  const [, version, why] = NEEDS_LINE.exec(body) ?? [];
  return version === undefined || why === undefined || versionOf(version) === null
    ? null
    : { version, why: whyOf(why) };
};

const stopOf = (body: string): Stop | null => {
  const found = STOP_LINE.exec(body);
  if (found === null) {
    return null;
  }
  const [, waits] = found;
  return waits === undefined
    ? { kind: "stopped" }
    : { kind: "stopping", waitsFor: waits === "nothing" ? [] : waits.split(", ") };
};

const stopText = (stop: Stop): string =>
  stop.kind === "stopped"
    ? "stopped"
    : `stopping, waits for ${stop.waitsFor.length === 0 ? "nothing" : stop.waitsFor.join(", ")}`;

const weeklyOf = (body: string): Weekly | null => {
  const [, used, resetsAt, keep, readAt] = WEEKLY_LINE.exec(body) ?? [];
  return used === undefined || resetsAt === undefined || keep === undefined || readAt === undefined
    ? null
    : {
        usedPercent: Number(used),
        resetsAtMs: Date.parse(resetsAt),
        keep: Number(keep),
        readAtMs: Date.parse(readAt),
      };
};

const runsOf = (body: string): ReadonlySet<number> => {
  const line = body.split("\n").find((text) => text.startsWith(ISSUES_LINE)) ?? "";
  return new Set([...line.matchAll(/#([1-9]\d*)/gu)].map(([, issue]) => Number(issue)));
};

const passedOf = (body: string): ReadonlyMap<number, number> => {
  const line = body.split("\n").find((text) => text.startsWith(PASSED_LINE)) ?? "";
  return new Map(
    [...line.matchAll(SINCE_ISSUE)].map(([, issue, since]) => [
      Number(issue),
      Date.parse(since ?? ""),
    ]),
  );
};

const takingOverOf = (body: string): Takeover | null => {
  const [, issue, from] = TAKING_OVER.exec(body) ?? [];
  return issue === undefined || from === undefined
    ? null
    : { issue: Number(issue), from: from.split(", ") };
};

const givingBackOf = (body: string): number | null => {
  const [, issue] = GIVING_BACK.exec(body) ?? [];
  return issue === undefined ? null : Number(issue);
};

export const parseHeartbeats = (
  comments: readonly DashboardComment[],
  nowMs: number,
  staleMs: number,
): readonly MachineHeartbeat[] =>
  comments
    .filter((comment) => comment.body.startsWith(DRIVE_HEARTBEAT_PREFIX))
    .map((comment) => ({
      commentId: comment.id,
      login: comment.login,
      version: pluginVersionOf(VERSION_LINE.exec(comment.body)?.[1] ?? ""),
      needs: needsOf(comment.body),
      stop: stopOf(comment.body),
      updatedAtMs: comment.updatedAtMs,
      stale: nowMs - comment.updatedAtMs >= staleMs,
      free: Number(FREE_LINE.exec(comment.body)?.[1] ?? 0),
      heldUntil: HELD_LINE.exec(comment.body)?.[1] ?? null,
      weekly: weeklyOf(comment.body),
      runs: runsOf(comment.body),
      passed: passedOf(comment.body),
      missingSkills: MISSING_LINE.exec(comment.body)?.[1]?.split(", ") ?? [],
      takingOver: takingOverOf(comment.body),
      givingBack: givingBackOf(comment.body),
    }));

const announcementLine = (announcement: Announcement): string =>
  announcement.kind === "taking-over"
    ? `${TAKING_OVER_LINE}#${announcement.issue} from ${announcement.from.join(", ")}`
    : `${GIVING_BACK_LINE}#${announcement.issue}`;

export const heartbeatAt = (
  body: string,
  updatedAtIso: string,
  announcement: Announcement | null,
): string =>
  body
    .split("\n")
    .filter((line) => !line.startsWith(TAKING_OVER_LINE) && !line.startsWith(GIVING_BACK_LINE))
    .flatMap((line) => {
      if (line.startsWith(UPDATED_LINE)) {
        return [`${UPDATED_LINE}${updatedAtIso}`];
      }
      return line.startsWith(ISSUES_LINE) && announcement !== null
        ? [line, announcementLine(announcement)]
        : [line];
    })
    .join("\n");

export const othersOf = (
  heartbeats: readonly MachineHeartbeat[],
  selfLogin: string,
): readonly Member[] =>
  heartbeats
    .filter((hb) => hb.login.toLowerCase() !== selfLogin.toLowerCase() && !hb.stale && hb.free > 0)
    .map(({ login, free, weekly, missingSkills }) => ({ login, free, weekly, missingSkills }));

export const runElsewhereOf = (
  heartbeats: readonly MachineHeartbeat[],
  selfLogin: string,
): ReadonlySet<number> =>
  new Set(
    heartbeats
      .filter((hb) => !hb.stale && !sameLogin(hb.login, selfLogin))
      .flatMap((hb) => [...hb.runs]),
  );

export const silentMachinesOf = (
  heartbeats: readonly MachineHeartbeat[],
  selfLogin: string,
): ReadonlyMap<string, number | null> =>
  new Map(
    heartbeats
      .filter((hb) => hb.stale && !sameLogin(hb.login, selfLogin))
      .map((hb) => [hb.login.toLowerCase(), hb.givingBack]),
  );

export const takeable = (
  silent: ReadonlyMap<string, number | null>,
  issue: number,
  assignee: string,
): boolean => {
  const givingBack = silent.get(assignee.toLowerCase());
  return givingBack !== undefined && givingBack !== issue;
};

export const contestedIssuesOf = (
  heartbeats: readonly MachineHeartbeat[],
  selfLogin: string,
): ReadonlyMap<number, ReadonlySet<string>> => {
  const self = selfLogin.toLowerCase();
  const takeovers = heartbeats.flatMap((hb) =>
    hb.takingOver === null || hb.login.toLowerCase() === self ? [] : [hb.takingOver],
  );
  return new Map(
    takeovers.map(({ issue }) => [
      issue,
      new Set(
        takeovers
          .filter((takeover) => takeover.issue === issue)
          .flatMap((takeover) => takeover.from.map((login) => login.toLowerCase())),
      ),
    ]),
  );
};

const isoOf = (ms: number): string => new Date(ms).toISOString();

type Work = Pick<HeartbeatInput["going"][number], "kind" | "issue">;

const issuesOf = (work: readonly Work[]): readonly string[] =>
  work
    .flatMap(({ issue }) => (issue === null ? [] : [issue]))
    .toSorted((a, b) => a - b)
    .map((n) => `#${n}`);

export const waitsForOf = (work: readonly Work[]): readonly string[] => [
  ...issuesOf(work),
  ...(work.some(({ kind }) => kind === "deps") ? ["deps"] : []),
];

const issuesLineOf = (going: HeartbeatInput["going"]): string =>
  `${ISSUES_LINE}${issuesOf(going).join(", ") || "none"}`;

const passedLineOf = (passed: ReadonlyMap<number, number>): readonly string[] =>
  passed.size === 0
    ? []
    : [
        `${PASSED_LINE}${[...passed]
          .toSorted((a: readonly [number, number], b: readonly [number, number]) => a[0] - b[0])
          .map(
            ([issue, sinceMs]: readonly [number, number]) => `#${issue} (since ${isoOf(sinceMs)})`,
          )
          .join(", ")}`,
      ];

export const renderHeartbeat = (input: HeartbeatInput): string =>
  [
    `${DRIVE_HEARTBEAT_PREFIX}${input.login}`,
    `Version: ${versionText(input.version)}`,
    ...(input.needs === null ? [] : [`Needs: ${input.needs.version}: ${whyOf(input.needs.why)}`]),
    ...(input.stop === null ? [] : [`Stop: ${stopText(input.stop)}`]),
    input.heldUntil === null
      ? `Runs: ${input.going.length} going, ${input.free} of ${input.runs} free`
      : `Runs: ${input.going.length} going, held until ${input.heldUntil}`,
    input.weekly === null
      ? "Weekly: not read"
      : `Weekly: spare ${spareOf(input.weekly).toFixed(2)}%/h, used ${input.weekly.usedPercent}%, resets ${isoOf(input.weekly.resetsAtMs)}, keep ${input.weekly.keep} (read ${isoOf(input.weekly.readAtMs)})`,
    issuesLineOf(input.going),
    ...passedLineOf(input.passed),
    ...(input.missingSkills.length === 0
      ? []
      : [`Missing skills: ${input.missingSkills.join(", ")}`]),
    ...input.going.map((run) =>
      run.kind === "deps" ? "- deps" : `- ${run.kind} #${run.issue ?? ""} ${run.url ?? ""}`,
    ),
    `${UPDATED_LINE}${input.updatedAtIso}`,
  ].join("\n");

export type MergedPr = { readonly number: number; readonly title: string; readonly url: string };

export type Machine = Pick<
  MachineHeartbeat,
  "commentId" | "login" | "version" | "needs" | "stop" | "stale" | "missingSkills"
>;

export type SkillWait = {
  readonly skill: string;
  readonly issues: readonly number[];
  readonly lackedBy: readonly string[] | "every drive";
};

export const skillWaitsOf = (
  ready: readonly OpenIssue[],
  skills: readonly SkillEntry[],
  machines: readonly Machine[],
): readonly SkillWait[] => {
  const live = machines.filter(({ stale, stop }) => !stale && stop === null);
  const inOrder = ready.toSorted((a, b) => a.number - b.number);
  return [...new Set(skills.map(({ skill }) => skill))].flatMap((skill): readonly SkillWait[] => {
    const lackedBy = live
      .filter(({ missingSkills }) => missingSkills.includes(skill))
      .map(({ login }) => login);
    const issues = inOrder.flatMap(({ number, labels }) => {
      const pick = resolveSkill(labels, skills);
      return pick.kind === "skill" && pick.skill === skill ? [number] : [];
    });
    return lackedBy.length === 0 || issues.length === 0
      ? []
      : [{ skill, issues, lackedBy: lackedBy.length === live.length ? "every drive" : lackedBy }];
  });
};

export const machinesOf = (
  heartbeats: readonly MachineHeartbeat[],
  own: Omit<Machine, "stale">,
): readonly Machine[] => {
  const machines: readonly Machine[] = [
    ...heartbeats.filter((hb) => hb.commentId !== own.commentId),
    { ...own, stale: false },
  ];
  return machines.toSorted((a, b) => a.commentId - b.commentId);
};

export type DashboardSnapshot = {
  readonly working: readonly {
    readonly number: number;
    readonly title: string;
    readonly url: string;
    readonly assignees: readonly string[];
  }[];
  readonly startWait: StartWait | null;
  readonly skillWaits: readonly SkillWait[];
  readonly holding: readonly Holding[];
  readonly waits: readonly {
    readonly label: string;
    readonly url: string;
    readonly detail: string;
  }[];
  readonly merged: readonly MergedPr[];
  readonly marks: MarkWaits;
  readonly queue: { readonly count: number; readonly number: number } | null;
  readonly machines: readonly Machine[];
};

export const snapshotOf = (
  issues: readonly OpenIssue[],
  startWait: StartWait | null,
  skillWaits: readonly SkillWait[],
  holding: readonly Holding[],
  holds: readonly HoldWait[],
  merged: readonly MergedPr[],
  marks: MarkWaits,
  queue: DashboardSnapshot["queue"],
  machines: readonly Machine[],
): DashboardSnapshot => {
  const byNumber = issues.toSorted((a, b) => a.number - b.number);
  const holdUrls = new Set(holds.map((hold) => hold.url));
  return {
    working: byNumber
      .filter((issue) => issue.assignees.length > 0)
      .map((issue) => ({
        number: issue.number,
        title: issue.title,
        url: issue.url,
        assignees: issue.assignees,
      })),
    startWait,
    skillWaits,
    holding,
    waits: [
      ...holds.map((hold) => ({
        label: "hold",
        url: hold.url,
        detail: `holds back ${hold.blocks.join(", ")}`,
      })),
      ...byNumber
        .filter((issue) => issue.labels.includes("ask") && !holdUrls.has(issue.url))
        .map((issue) => ({ label: "ask", url: issue.url, detail: issue.title })),
    ],
    merged,
    marks,
    queue,
    machines,
  };
};

const SECTION_LIMIT = BODY_LIMIT / 6 - 200;

const section = (heading: string, lines: readonly string[]): readonly string[] => [
  `## ${heading}`,
  "",
  ...(lines.length === 0 ? ["None."] : linesWithin(lines, SECTION_LIMIT)),
  "",
];

const codesOr = (none: string, texts: readonly string[]): string =>
  texts.map((text) => `\`${text}\``).join(", ") || none;

const AND = new Intl.ListFormat("en");

const numbered = (issues: readonly number[]): string =>
  AND.format(issues.map((number) => `#${number}`));

const numbersIn = (issues: RunWait["issues"]): readonly number[] =>
  issues.map(({ number }) => number);

const runWaitLine = ({ issues, runs }: RunWait): string =>
  `- ${numbered(numbersIn(issues))} ${issues.length === 1 ? "waits" : "wait"} for ${numbered(numbersIn(runs))}, which ${runs.length === 1 ? "is" : "are"} running: likely conflict.`;

const startWaitLines = (wait: StartWait | null): readonly string[] => {
  if (wait === null) {
    return [];
  }
  return wait.on === "deps"
    ? ["- deps is running. The drives pick issues once it has ended."]
    : wait.waits.map(runWaitLine);
};

const skillWaitLine = ({ skill, issues, lackedBy }: SkillWait): string =>
  `- ${numbered(issues)} ${issues.length === 1 ? "needs" : "need"} the skill \`${skill}\`, which ${
    lackedBy === "every drive"
      ? "no running drive has"
      : `${AND.format(lackedBy.map((login) => `\`${login}\``))} ${lackedBy.length === 1 ? "lacks" : "lack"}. Only the other drives start ${issues.length === 1 ? "it" : "them"}`
  }.`;

const keptOutLine = ({ number, author }: KeptOut): string =>
  `- #${number} carries \`${MARK_LABEL}\`, but ${author === null ? "its author's account is gone" : `its author \`${author}\` has no write access`}, so no drive starts it. A member who wants it done files an issue of their own.`;

const markLines = ({ unmarked, keptOut }: MarkWaits): readonly string[] => [
  ...(unmarked === 0
    ? []
    : [
        `- ${unmarked} open ${unmarked === 1 ? "issue carries" : "issues carry"} no \`${MARK_LABEL}\`, so no drive starts ${unmarked === 1 ? "it" : "them"}.`,
      ]),
  ...keptOut.map(keptOutLine),
];

const holdingLine = ({ number, title, labels, assignees, blocks }: Holding): string =>
  `- #${number} ${title} (labels: ${codesOr("none", labels)}; assigned to: ${codesOr("nobody", assignees)}) holds back ${blocks.length}: ${blocks.map((block) => `#${block.number}`).join(", ")}`;

const driveLine = ({ login, version, needs, stop, stale, missingSkills }: Machine): string =>
  [
    `- \`${login}\`: ${version === null ? "unknown" : versionText(version)}`,
    ...(stop === null ? [] : [stopText(stop)]),
    ...(stale && stop?.kind !== "stopped" ? ["silent"] : []),
    ...(needs === null
      ? []
      : [`needs ${needs.version} and starts nothing: \`${whyOf(needs.why)}\``]),
    ...(missingSkills.length === 0 ? [] : [`lacks ${codesOr("", missingSkills)}`]),
  ].join(", ");

export const renderDashboardBody = (snapshot: DashboardSnapshot): string =>
  [
    "This issue shows what the drives of this repository work on. The drives keep it current; their comments below are their heartbeats.",
    "",
    ...(snapshot.queue === null
      ? []
      : [`Ready, not started: ${snapshot.queue.count} (#${snapshot.queue.number})`, ""]),
    ...section(
      "Working",
      snapshot.working.map(
        (w) => `- #${w.number} ${w.title} (${w.assignees.map((a) => `\`${a}\``).join(", ")})`,
      ),
    ),
    ...section("Waiting to start", [
      ...markLines(snapshot.marks),
      ...startWaitLines(snapshot.startWait),
      ...snapshot.skillWaits.map(skillWaitLine),
    ]),
    ...section("Holding back others", snapshot.holding.map(holdingLine)),
    ...section(
      "Waiting on you",
      snapshot.waits.map((w) => `- ${w.label}: ${w.url} ${w.detail}`),
    ),
    ...section(
      "Merged in the last 24 hours",
      snapshot.merged.map((pr) => `- #${pr.number} ${pr.title} ${pr.url}`),
    ),
    ...section("Drives", snapshot.machines.map(driveLine)),
  ].join("\n");
