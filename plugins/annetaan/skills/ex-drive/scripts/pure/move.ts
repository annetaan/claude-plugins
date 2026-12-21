import type { Installed } from "../../../../scripts/plugin-copy.ts";
import type { DepsLock } from "../../../../scripts/pure/deps-dashboard.ts";
import {
  compareVersions,
  versionOf,
  type PluginVersion,
} from "../../../../scripts/pure/version.ts";
import type { MachineHeartbeat } from "./dashboard.ts";

export const MOVE_RETRY_MS = 10 * 60_000;

export type Failed = { readonly to: string; readonly why: string; readonly atMs: number };

export type Moves = {
  readonly seen: string | null;
  readonly update: Failed | null;
  readonly come: readonly Failed[];
};

export type Copy = { readonly version: string; readonly dir: string };

export type Labelled = Copy & { readonly there: boolean };

export type Step =
  | { readonly kind: "current" }
  | { readonly kind: "move"; readonly to: string }
  | { readonly kind: "update"; readonly to: string }
  | { readonly kind: "held"; readonly needs: string; readonly why: string };

export const isAbove = (a: string, b: string): boolean => {
  const [first, second] = [versionOf(a), versionOf(b)];
  return first !== null && second !== null && compareVersions(first, second) > 0;
};

const highestOf = (versions: readonly string[]): string | null =>
  versions.reduce<string | null>(
    (highest, version) => (highest === null || isAbove(version, highest) ? version : highest),
    null,
  );

const releasedOf = (version: PluginVersion | null | undefined): readonly string[] =>
  version?.released === true ? [version.version] : [];

export const newestKnown = (
  heartbeats: readonly Pick<MachineHeartbeat, "version" | "stale">[],
  lock: Pick<DepsLock, "version"> | null,
  lastRun: { readonly version: PluginVersion | null } | null,
): string | null =>
  highestOf([
    ...heartbeats.filter((hb) => !hb.stale).flatMap((hb) => releasedOf(hb.version)),
    ...releasedOf(lock?.version),
    ...releasedOf(lastRun?.version),
  ]);

const WHY_LIMIT = 200;

export const whyOf = (text: string): string =>
  Array.from(text.replaceAll(/[`\s\p{Cc}]+/gu, " ").trim())
    .slice(0, WHY_LIMIT)
    .join("")
    .trim();

const isFresh = ({ atMs }: Failed, nowMs: number): boolean => nowMs - atMs < MOVE_RETRY_MS;

const failedNow = (
  failures: readonly Failed[],
  version: string,
  nowMs: number,
): Failed | undefined =>
  failures.find((failure) => failure.to === version && isFresh(failure, nowMs));

export const comeFailed = (moves: Moves, failed: Failed): Moves => ({
  ...moves,
  come: [
    ...moves.come.filter((other) => other.to !== failed.to && isFresh(other, failed.atMs)),
    failed,
  ],
});

const newerCopies = (
  own: string,
  labelled: Labelled | null,
  installed: Installed,
  { come }: Moves,
  nowMs: number,
): readonly Copy[] => {
  const worked = labelled !== null && isAbove(labelled.version, own) ? labelled : null;
  const usable: readonly Copy[] = [
    ...(installed.kind === "installed" && !isAbove(worked?.version ?? own, installed.version)
      ? [installed]
      : []),
    ...(worked !== null &&
    worked.there &&
    !(installed.kind === "installed" && installed.version === worked.version)
      ? [worked]
      : []),
  ];
  return usable
    .filter(({ version }) => isAbove(version, own) && failedNow(come, version, nowMs) === undefined)
    .map(({ version, dir }) => ({ version, dir }));
};

export const candidatesOf = (
  own: Copy,
  labelled: Labelled | null,
  installed: Installed,
  moves: Moves,
  nowMs: number,
): readonly Copy[] => [...newerCopies(own.version, labelled, installed, moves, nowMs), own];

export const seenIn = (installed: Installed, own: string, moves: Moves): Moves =>
  installed.kind === "unread"
    ? moves
    : {
        ...moves,
        seen:
          installed.kind === "installed" && isAbove(installed.version, own)
            ? installed.version
            : null,
      };

const lastSeen = ({ seen, come }: Moves): readonly string[] => [
  ...(seen === null ? [] : [seen]),
  ...come.map(({ to }) => to),
];

export const stepOf = (
  own: PluginVersion,
  labelled: Labelled | null,
  installed: Installed,
  known: string | null,
  moves: Moves,
  nowMs: number,
): Step => {
  const [next] = newerCopies(own.version, labelled, installed, moves, nowMs);
  if (next !== undefined) {
    return { kind: "move", to: next.version };
  }
  const needs = highestOf([
    ...(known === null ? [] : [known]),
    ...(labelled === null ? [] : [labelled.version]),
    ...(installed.kind === "installed" ? [installed.version] : []),
    ...(installed.kind === "unread" ? lastSeen(moves) : []),
  ]);
  if (needs === null || !isAbove(needs, own.version)) {
    return { kind: "current" };
  }
  const held = (why: string): Step => ({ kind: "held", needs, why });
  const unmoved = failedNow(moves.come, needs, nowMs);
  if (unmoved !== undefined) {
    return held(unmoved.why);
  }
  if (installed.kind === "working-tree") {
    return held(
      own.released
        ? "the plugin is not installed and enabled in this clone"
        : "the drive runs from a working tree",
    );
  }
  if (installed.kind === "unread") {
    return held(whyOf(`the installed plugins could not be read: ${installed.error}`));
  }
  if (!installed.autoUpdate) {
    return held("auto updates of the plugin are off");
  }
  const failed = failedNow(moves.update === null ? [] : [moves.update], needs, nowMs);
  return failed === undefined ? { kind: "update", to: needs } : held(failed.why);
};
