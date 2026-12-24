import { DEPS_LOCK_PREFIX } from "./comment-markers.ts";
import { BODY_LIMIT, type DashboardComment } from "./dashboards.ts";
import type { Change, Conflict, Wait } from "./deps-graph.ts";
import { splitLines, squeeze } from "./text.ts";
import { pluginVersionOf, versionText, type PluginVersion } from "./version.ts";

export const DEPS_LOCK_TTL_MS = 10 * 60_000;

export type DepsLock = {
  readonly commentId: number;
  readonly login: string;
  readonly updatedAtMs: number;
  readonly version: PluginVersion | null;
};

const LOCK_VERSION = /^[^\r\n]*\(updated \S+, plugin ([^\r\n]+)\)(?=[\r\n]|$)/u;

export type DepsLockState = {
  readonly holder: DepsLock | null;
  readonly expiredIds: readonly number[];
};

export const depsLockOf = (comments: readonly DashboardComment[], nowMs: number): DepsLockState => {
  const locks = comments.filter((comment) => comment.body.startsWith(DEPS_LOCK_PREFIX));
  const expired = (comment: DashboardComment): boolean =>
    nowMs - comment.updatedAtMs >= DEPS_LOCK_TTL_MS;
  const holder = locks.filter((comment) => !expired(comment)).toSorted((a, b) => a.id - b.id)[0];
  return {
    holder:
      holder === undefined
        ? null
        : {
            commentId: holder.id,
            login: holder.login,
            updatedAtMs: holder.updatedAtMs,
            version: pluginVersionOf(LOCK_VERSION.exec(holder.body)?.[1] ?? ""),
          },
    expiredIds: locks.filter(expired).map((comment) => comment.id),
  };
};

export const renderDepsLock = (
  login: string,
  updatedAtIso: string,
  version: PluginVersion,
): string =>
  `${DEPS_LOCK_PREFIX}${login} (updated ${updatedAtIso}, plugin ${versionText(version)})`;

export const DEPS_TRIES = 2;

export type StaleIssue = {
  readonly number: number;
  readonly fingerprint: string;
  readonly tries: number;
};

export type UnjudgedIssue = StaleIssue & { readonly problem: string | null };

export type DepsReport = {
  readonly login: string;
  readonly at: string;
  readonly sha: string;
  readonly version: PluginVersion;
  readonly needs: readonly Change[];
  readonly waitsOnYou: readonly Wait[];
  readonly conflicts: readonly Conflict[];
  readonly stale: readonly UnjudgedIssue[];
};

const PROBLEM_LIMIT = 120;

const OPENING =
  "This issue shows how the open issues of this repository depend on each other, as the last ex-deps run that finished left them. A run holds its lock with a comment below while it works.";

const STALE_INTRO = `ex-deps has not judged the present text of these issues, or they still need the label of a skill. A drive tries one text ${DEPS_TRIES} times. An issue that waits on you is judged again once it is edited or you run \`/annetaan:ex-deps\`.`;

const LAST_RUN = /^Last run: \S+, \S+, at [^\s,]+(?:, plugin (.+))?/mu;

const STALE_HEADING = /^## Stale[ \t]*\r?$/gmu;

const CONFLICTS = "Likely to conflict";

const CONFLICTS_HEADING = /^## Likely to conflict[ \t]*\r?$/gmu;

const MORE_LINE = /^- and ([0-9]+) more pairs$/u;

const STALE_LINE =
  /^- #([1-9][0-9]*): tried ([0-9]+) times? \(`([^`]+)`\)(?:, waits on you)?[ \t]*$/u;

const numbered = (numbers: readonly number[]): string => numbers.map((n) => `#${n}`).join(", ");

const edgeLine = (change: Change): string =>
  `- #${change.blocked} waits on #${change.by}: ${change.why}`;

const conflictLine = (pair: Conflict): string =>
  `- #${pair.a} and #${pair.b} both change ${pair.files.join(", ")}`;

const problemLines = (problem: string | null): readonly string[] =>
  problem === null
    ? []
    : [`  - Last try: ${Array.from(squeeze(problem)).slice(0, PROBLEM_LIMIT).join("")}`];

const staleLines = ({ number, fingerprint, tries, problem }: UnjudgedIssue): readonly string[] => [
  `- #${number}: tried ${tries} ${tries === 1 ? "time" : "times"} (\`${fingerprint}\`)${tries >= DEPS_TRIES ? ", waits on you" : ""}`,
  ...problemLines(problem),
];

const section = (heading: string, lines: readonly string[]): string =>
  `## ${heading}\n\n${(lines.length === 0 ? ["None."] : lines).join("\n")}\n`;

const staleSection = (stale: readonly UnjudgedIssue[], leftOut: number): string =>
  `## Stale\n\n${STALE_INTRO}\n\n${[
    ...(stale.length === 0 ? ["None."] : stale.flatMap(staleLines)),
    ...(leftOut === 0 ? [] : [`\nThe last problem of ${leftOut} more issues is left out.`]),
  ].join("\n")}\n`;

const withoutProblem = (issue: UnjudgedIssue): UnjudgedIssue => ({ ...issue, problem: null });

const cutStaleSection = (stale: readonly UnjudgedIssue[], room: number): string => {
  const whole = staleSection(stale, 0);
  if (whole.length <= room) {
    return whole;
  }
  let used = staleSection(stale.map(withoutProblem), stale.length).length;
  const firstOver = stale.findIndex(({ problem }) => {
    used += problemLines(problem).reduce((sum, line) => sum + line.length + 1, 0);
    return used > room;
  });
  const shown = firstOver === -1 ? stale.length : firstOver;
  const leftOut = stale.slice(shown).filter(({ problem }) => problem !== null).length;
  return staleSection(
    [...stale.slice(0, shown), ...stale.slice(shown).map(withoutProblem)],
    leftOut,
  );
};

const staleStart = (body: string): number | null =>
  [...body.matchAll(STALE_HEADING)].at(-1)?.index ?? null;

export const triesOf = (body: string): ReadonlyMap<number, StaleIssue> => {
  const start = staleStart(body);
  return new Map(
    start === null
      ? []
      : splitLines(body.slice(start)).flatMap((line) => {
          const [, number, tries, fingerprint] = STALE_LINE.exec(line.trimEnd()) ?? [];
          return number === undefined || tries === undefined || fingerprint === undefined
            ? []
            : [[Number(number), { number: Number(number), fingerprint, tries: Number(tries) }]];
        }),
  );
};

export const triesAt = (
  tries: ReadonlyMap<number, StaleIssue>,
  issue: Pick<StaleIssue, "number" | "fingerprint">,
): number => {
  const found = tries.get(issue.number);
  return found?.fingerprint === issue.fingerprint ? found.tries : 0;
};

export const attempted = (
  stale: readonly Pick<StaleIssue, "number" | "fingerprint">[],
  before: ReadonlyMap<number, StaleIssue>,
): readonly UnjudgedIssue[] =>
  stale.map(({ number, fingerprint }) => ({
    number,
    fingerprint,
    tries: triesAt(before, { number, fingerprint }) + 1,
    problem: null,
  }));

const cutConflicts = (report: string, room: number): string => {
  const start = [...report.matchAll(CONFLICTS_HEADING)].at(-1)?.index;
  if (report.length <= room || start === undefined) {
    return report;
  }
  const lines = splitLines(report.slice(start)).filter((line) => line.startsWith("- "));
  const pairs = lines.filter((line) => !MORE_LINE.test(line));
  const hidden = lines.reduce((sum, line) => sum + Number(MORE_LINE.exec(line)?.[1] ?? 0), 0);
  const cutTo = (shown: number): string =>
    `${report.slice(0, start)}${section(CONFLICTS, [
      ...pairs.slice(0, shown),
      `- and ${hidden + pairs.length - shown} more pairs`,
    ])}`.trimEnd();
  const left = room - cutTo(0).length;
  let used = 0;
  const firstOver = pairs.findIndex((line) => {
    used += line.length + 1;
    return used > left;
  });
  return cutTo(firstOver === -1 ? pairs.length : firstOver);
};

export const withStale = (body: string, stale: readonly UnjudgedIssue[]): string => {
  const report = body.slice(0, staleStart(body) ?? body.length).trimEnd();
  const gap = report === "" ? "" : "\n\n";
  const least = Math.min(report.length, cutConflicts(report, 0).length) + gap.length;
  const tail = `${gap}${cutStaleSection(stale, BODY_LIMIT - least)}`;
  return `${cutConflicts(report, BODY_LIMIT - tail.length)}${tail}`;
};

export const renderDepsDashboard = (report: DepsReport | null): string =>
  report === null
    ? withStale(`${OPENING}\n\nNo ex-deps run has finished yet.`, [])
    : withStale(
        [
          `${OPENING}\n`,
          `Last run: ${report.login}, ${report.at}, at ${report.sha}, plugin ${versionText(report.version)}\n`,
          section("Needs", report.needs.map(edgeLine)),
          section(
            "Waiting on you",
            report.waitsOnYou.map((wait) => `- #${wait.number} waits on ${numbered(wait.holds)}`),
          ),
          section(CONFLICTS, report.conflicts.map(conflictLine)),
        ].join("\n"),
        report.stale,
      );

export const lastRunOf = (body: string): { readonly version: PluginVersion | null } | null => {
  const found = LAST_RUN.exec(body);
  return found === null ? null : { version: pluginVersionOf(found[1] ?? "") };
};
