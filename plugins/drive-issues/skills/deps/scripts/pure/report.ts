import type { Change, Wait } from "../../../../scripts/pure/deps-graph.ts";
import { SETTINGS_PATH } from "../../../../scripts/pure/drive-settings.ts";
import { squeeze } from "../../../../scripts/pure/text.ts";

export type UrlOf = (issue: number) => string;

export type RunReport = {
  readonly unjudged: readonly { readonly number: number; readonly problems: readonly string[] }[];
  readonly added: readonly Change[];
  readonly removed: readonly Change[];
  readonly labelled: readonly { readonly number: number; readonly label: string }[];
  readonly waitsOnYou: readonly Wait[];
  readonly changed: readonly number[];
  readonly dashboard: string;
};

const part = (heading: string, lines: readonly string[]): readonly string[] =>
  lines.length === 0 ? [] : [[heading, ...lines].join("\n")];

const edgeText = ({ blocked, by, why }: Change, urlOf: UrlOf): string =>
  `${urlOf(blocked)} waits on ${urlOf(by)} : ${squeeze(why)}`;

export const reportOf = (report: RunReport, urlOf: UrlOf): string => {
  const edges = (changes: readonly Change[]): readonly string[] =>
    changes.map((change) => `- ${edgeText(change, urlOf)}`);
  const still = report.added.length + report.removed.length + report.labelled.length === 0;
  return [
    ...part(
      "Not judged. The next run tries these issues again:",
      report.unjudged.flatMap(({ number, problems }) => [
        `- ${urlOf(number)}`,
        ...problems.map((problem) => `  - ${squeeze(problem)}`),
      ]),
    ),
    ...part("Added:", edges(report.added)),
    ...part("Removed:", edges(report.removed)),
    ...part(
      "Labelled:",
      report.labelled.map(({ number, label }) => `- ${urlOf(number)} : ${label}`),
    ),
    ...part(
      "Waiting on you:",
      report.waitsOnYou.map(
        ({ number, holds }) => `- ${urlOf(number)} waits on ${holds.map(urlOf).join(" ")}`,
      ),
    ),
    ...part(
      "New, or edited during the run. The next run judges these issues:",
      report.changed.map((number) => `- ${urlOf(number)}`),
    ),
    ...(still ? ["Nothing changed."] : []),
    `Dashboard: ${report.dashboard}`,
  ].join("\n\n");
};

export const settingsMessage = (problems: readonly string[]): string =>
  [
    `The settings cannot be read, so nothing was written. /drive-issues:settings sets ${SETTINGS_PATH} up or mends it in a pull request. Fix it on the default branch, then run deps again:`,
    ...problems.map((problem) => `- ${problem}`),
  ].join("\n");

export const lockedMessage = (
  holder: { readonly login: string; readonly lapses: string; readonly url: string } | null,
): string =>
  holder === null
    ? "The lock could not be taken, and no live lock shows now. Nothing was written. Run deps again."
    : `deps is already running, started by ${holder.login}. Nothing was written. Its lock lapses at ${holder.lapses} unless that run goes on: ${holder.url}`;

export const lostMessage = (holder: string | null): string =>
  `${holder === null ? "The lock of this run lapsed" : `A run started by ${holder} holds the lock now`}. No edge, no record and no label was written. The next run judges the same issues again.`;

export const cycleMessage = (ring: readonly number[], urlOf: UrlOf): string =>
  [
    "These issues wait on each other in a ring, so no edge, no record and no label was written. Edit the issue whose need does not hold, or take off a blocked-by edge, then run deps again:",
    ring.map(urlOf).join(" waits on\n"),
  ].join("\n");
