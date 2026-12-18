import { DEPS_LOCK_PREFIX } from "./comment-markers.ts";
import type { DashboardComment } from "./dashboards.ts";
import type { Change, Held, Unordered, Wait } from "./deps-graph.ts";

export const DEPS_LOCK_TTL_MS = 10 * 60_000;

export type DepsLock = {
  readonly commentId: number;
  readonly login: string;
  readonly updatedAtMs: number;
};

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
        : { commentId: holder.id, login: holder.login, updatedAtMs: holder.updatedAtMs },
    expiredIds: locks.filter(expired).map((comment) => comment.id),
  };
};

export const renderDepsLock = (login: string, updatedAtIso: string): string =>
  `${DEPS_LOCK_PREFIX}${login} (updated ${updatedAtIso})`;

export type DepsReport = {
  readonly login: string;
  readonly at: string;
  readonly sha: string;
  readonly added: readonly Change[];
  readonly removed: readonly Change[];
  readonly held: readonly Held[];
  readonly unordered: readonly Unordered[];
  readonly waitsOnYou: readonly Wait[];
  readonly stale: readonly number[];
};

const OPENING =
  "This issue shows the report of the last ex-deps run that finished in this repository. A run holds its lock with a comment below while it works.";

const numbered = (numbers: readonly number[]): string => numbers.map((n) => `#${n}`).join(", ");

const edgeLine = (change: Change): string =>
  `- #${change.blocked} waits on #${change.by}: ${change.why}`;

const section = (heading: string, lines: readonly string[]): readonly string[] => [
  `## ${heading}`,
  "",
  ...(lines.length === 0 ? ["None."] : lines),
  "",
];

export const renderDepsDashboard = (report: DepsReport | null): string =>
  report === null
    ? [OPENING, "", "No ex-deps run has finished yet.", ""].join("\n")
    : [
        OPENING,
        "",
        `Last run: ${report.login}, ${report.at}, at ${report.sha}`,
        "",
        ...section("Added", report.added.map(edgeLine)),
        ...section("Removed", report.removed.map(edgeLine)),
        ...section(
          "Held",
          report.held.map((held) => `- ${held.action}: ${edgeLine(held).slice(2)}`),
        ),
        ...section(
          "Unordered",
          report.unordered.map(
            (pair) => `- #${pair.a} and #${pair.b} share ${pair.files.join(", ")}`,
          ),
        ),
        ...section(
          "Waiting on you",
          report.waitsOnYou.map((wait) => `- #${wait.number} waits on ${numbered(wait.holds)}`),
        ),
        ...section(
          "Still stale",
          report.stale.map((n) => `- #${n}`),
        ),
      ].join("\n");
