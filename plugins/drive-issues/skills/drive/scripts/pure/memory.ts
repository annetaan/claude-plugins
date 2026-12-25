import type { StaleIssue } from "../../../../scripts/pure/deps-dashboard.ts";
import { isObject, parseJson, type JsonObject } from "../../../../scripts/pure/json.ts";
import { KEEP_DEFAULT, keepOf, type Percent } from "../../../../scripts/pure/room.ts";
import { countOf } from "../../../../scripts/pure/text.ts";
import { versionOf, versionText, type PluginVersion } from "../../../../scripts/pure/version.ts";
import { CLONE_LABEL, ROLE_LABEL, roleOf, type CoreDetail, type Role } from "./drive-terminal.ts";
import type { Failed, Moves } from "./move.ts";
import type { HeldWhy } from "./report.ts";

export const RUNS_LABEL = "drive-issues.runs";
export const KEEP_LABEL = "drive-issues.keep";
export const HELD_LABEL = "drive-issues.held";
export const SHOWN_LABEL = "drive-issues.shown";
export const FAILING_LABEL = "drive-issues.failing";
export const UNSTARTED_LABEL = "drive-issues.unstarted";
export const DEPS_STARTS_LABEL = "drive-issues.deps-starts";
export const PLUGIN_LABEL = "drive-issues.plugin";
export const MOVES_LABEL = "drive-issues.moves";
export const STOP_LABEL = "drive-issues.stop";

export const DEFAULT_RUNS = 2;

export const FAILING_LIMIT_MS = 30 * 60_000;

export const FAILING_GAP_MS = 10 * 60_000;

export type StopState = "asked" | "stopped";

export type HeldLine = HeldWhy & { readonly keep: number; readonly readAt: string };

export type Failing = { readonly since: string; readonly last: string; readonly error: string };

export type DepsStarts = {
  readonly version: string | null;
  readonly starts: ReadonlyMap<number, StaleIssue>;
};

export type Memory = {
  readonly role: Role | null;
  readonly clone: string | null;
  readonly runs: number;
  readonly keep: number;
  readonly plugin: string | null;
  readonly stop: StopState | null;
  readonly held: HeldLine | null;
  readonly shown: string | null;
  readonly failing: Failing | null;
  readonly unstarted: ReadonlyMap<number, string>;
  readonly depsStarts: DepsStarts;
  readonly moves: Moves;
  readonly labels: Readonly<Record<string, string>>;
};

export type MemoryChange = {
  readonly role?: "drive" | null;
  readonly clone?: string;
  readonly runs?: number;
  readonly keep?: number;
  readonly plugin?: string;
  readonly stop?: StopState | null;
  readonly held?: HeldLine | null;
  readonly shown?: string | null;
  readonly failing?: Failing | null;
  readonly unstarted?: ReadonlyMap<number, string>;
  readonly depsStarts?: DepsStarts;
  readonly moves?: Moves;
};

const objectOf = (text: string | undefined): JsonObject => {
  const value = text === undefined ? undefined : parseJson(text);
  return isObject(value) ? value : {};
};

const stopOf = (text: string | undefined): StopState | null =>
  text === "asked" || text === "stopped" ? text : null;

const percentOf = (value: unknown): Percent | null =>
  typeof (value as { readonly usedPercent?: unknown } | null | undefined)?.usedPercent === "number"
    ? (value as Percent)
    : null;

const isTime = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

const heldOf = (text: string | undefined): HeldLine | null => {
  const { reason, keep, until, readAt, fiveHour, sevenDay } = objectOf(text);
  if (typeof keep !== "number" || !isTime(until) || !isTime(readAt)) {
    return null;
  }
  if (reason === "unread") {
    return { reason, keep, until, readAt };
  }
  const seven = percentOf(sevenDay);
  const five = percentOf(fiveHour);
  return reason === "usage" && seven !== null && (fiveHour === null || five !== null)
    ? { reason, keep, until, readAt, fiveHour: five, sevenDay: seven }
    : null;
};

const failingOf = (text: string | undefined): Failing | null => {
  const { since, last, error } = objectOf(text);
  return isTime(since) && isTime(last) && typeof error === "string" ? { since, last, error } : null;
};

const unstartedOf = (text: string | undefined): ReadonlyMap<number, string> =>
  new Map(
    Object.entries(objectOf(text)).flatMap(([key, error]: readonly [string, unknown]) => {
      const issue = countOf(key);
      return issue === null || typeof error !== "string" ? [] : [[issue, error] as const];
    }),
  );

const keptStartsOf = (text: string | undefined): DepsStarts => {
  const { version, texts } = objectOf(text);
  return {
    version: typeof version === "string" ? version : null,
    starts: new Map(
      Object.entries(texts ?? {}).flatMap(([key, entry]: readonly [string, unknown]) => {
        const number = countOf(key);
        const { fingerprint, starts } = (entry ?? {}) as JsonObject;
        return number === null || typeof fingerprint !== "string" || typeof starts !== "number"
          ? []
          : [[number, { number, fingerprint, tries: starts }] as const];
      }),
    ),
  };
};

const failedOf = (value: unknown): readonly Failed[] => {
  const { to, why, atMs } = (value ?? {}) as JsonObject;
  return typeof to === "string" &&
    versionOf(to) !== null &&
    typeof why === "string" &&
    typeof atMs === "number"
    ? [{ to, why, atMs }]
    : [];
};

const movesOf = (text: string | undefined): Moves => {
  const { seen, update, come } = objectOf(text);
  return {
    seen: typeof seen === "string" && versionOf(seen) !== null ? seen : null,
    update: failedOf(update)[0] ?? null,
    come: Array.isArray(come) ? come.flatMap(failedOf) : [],
  };
};

export const memoryOf = (detail: Pick<CoreDetail, "labels">): Memory => {
  const labels = detail.labels ?? {};
  return {
    role: roleOf(detail),
    clone: labels[CLONE_LABEL] ?? null,
    runs: countOf(labels[RUNS_LABEL]) ?? DEFAULT_RUNS,
    keep: keepOf(labels[KEEP_LABEL] ?? "") ?? KEEP_DEFAULT,
    plugin: labels[PLUGIN_LABEL] ?? null,
    stop: stopOf(labels[STOP_LABEL]),
    held: heldOf(labels[HELD_LABEL]),
    shown: labels[SHOWN_LABEL] ?? null,
    failing: failingOf(labels[FAILING_LABEL]),
    unstarted: unstartedOf(labels[UNSTARTED_LABEL]),
    depsStarts: keptStartsOf(labels[DEPS_STARTS_LABEL]),
    moves: movesOf(labels[MOVES_LABEL]),
    labels,
  };
};

export const depsStartsIn = (
  kept: DepsStarts,
  own: PluginVersion,
): ReadonlyMap<number, StaleIssue> => (kept.version === versionText(own) ? kept.starts : new Map());

export const movesLine = (moves: Moves): string =>
  moves.seen === null && moves.update === null && moves.come.length === 0
    ? ""
    : JSON.stringify(moves);

export const unstartedLine = (unstarted: ReadonlyMap<number, string>): string =>
  unstarted.size === 0 ? "" : JSON.stringify(Object.fromEntries(unstarted));

export const depsStartsLine = ({ version, starts }: DepsStarts): string =>
  JSON.stringify({
    version,
    texts: Object.fromEntries(
      [...starts.values()].map(({ number, fingerprint, tries }) => [
        number,
        { fingerprint, starts: tries },
      ]),
    ),
  });

type Field = keyof MemoryChange;

type Written = { readonly [F in Field]-?: Exclude<MemoryChange[F], undefined> };

const plainText = (value: string | number | null): string => (value === null ? "" : String(value));

const jsonText = (value: HeldLine | Failing | null): string =>
  value === null ? "" : JSON.stringify(value);

const WRITERS: {
  readonly [F in Field]: {
    readonly label: string;
    readonly text: (value: Written[F]) => string;
  };
} = {
  role: { label: ROLE_LABEL, text: plainText },
  clone: { label: CLONE_LABEL, text: plainText },
  runs: { label: RUNS_LABEL, text: plainText },
  keep: { label: KEEP_LABEL, text: plainText },
  plugin: { label: PLUGIN_LABEL, text: plainText },
  stop: { label: STOP_LABEL, text: plainText },
  held: { label: HELD_LABEL, text: jsonText },
  shown: { label: SHOWN_LABEL, text: plainText },
  failing: { label: FAILING_LABEL, text: jsonText },
  unstarted: { label: UNSTARTED_LABEL, text: unstartedLine },
  depsStarts: { label: DEPS_STARTS_LABEL, text: depsStartsLine },
  moves: { label: MOVES_LABEL, text: movesLine },
};

const fieldsOf = (change: MemoryChange): readonly Field[] =>
  Object.keys(change) as readonly Field[];

const textIn = <F extends Field>(change: MemoryChange, field: F): string =>
  WRITERS[field].text(change[field] as Written[F]);

export const labelsOf = (change: MemoryChange): readonly string[] =>
  fieldsOf(change).map((field) => `${WRITERS[field].label}=${textIn(change, field)}`);

export const changedFrom = ({ labels }: Memory, change: MemoryChange): MemoryChange =>
  Object.fromEntries(
    fieldsOf(change)
      .filter((field) => textIn(change, field) !== (labels[WRITERS[field].label] ?? ""))
      .map((field) => [field, change[field]]),
  );

export type FailingStep = { readonly status: "again" | "stop"; readonly failing: Failing };

export const failingStep = (
  kept: Failing | null,
  round: { readonly beganMs: number; readonly endedMs: number; readonly error: string },
): FailingStep => {
  const last = new Date(round.endedMs).toISOString();
  const failing =
    kept !== null && round.beganMs - Date.parse(kept.last) <= FAILING_GAP_MS
      ? { ...kept, last }
      : { since: last, last, error: round.error };
  return {
    status: round.endedMs - Date.parse(failing.since) >= FAILING_LIMIT_MS ? "stop" : "again",
    failing,
  };
};

const KEPT_OF_FINGERPRINT = 12;

export const shortFingerprint = (fingerprint: string): string =>
  fingerprint.slice(0, KEPT_OF_FINGERPRINT);
