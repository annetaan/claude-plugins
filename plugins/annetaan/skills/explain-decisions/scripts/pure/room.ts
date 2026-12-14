export type Reading = { readonly usedPercent: number; readonly resetsAtMs: number };
export type Room = { readonly kind: "room" } | { readonly kind: "wait"; readonly untilMs: number };
export type Hours = { readonly from: number; readonly to: number };

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const DAY_MINUTES = 1440;
const LINE_AT_RESET = 90;
const LINE_PER_HOUR = 20;
const WORK_HOURS = 2;
const LEAST_RESERVE = 2;

type RateLimitEvent = {
  readonly type?: unknown;
  readonly rate_limit_info?: {
    readonly status?: unknown;
    readonly unifiedWindows?: {
      readonly five_hour?: { readonly utilization?: unknown; readonly resetsAt?: unknown };
    };
  };
};

const eventOf = (line: string): RateLimitEvent | null => {
  try {
    const value = JSON.parse(line) as RateLimitEvent | null;
    return value?.type === "rate_limit_event" ? value : null;
  } catch {
    return null;
  }
};

export const readingOf = (streamJson: string): Reading | null => {
  const info = streamJson
    .split("\n")
    .flatMap((line) => eventOf(line) ?? [])
    .at(-1)?.rate_limit_info;
  const { utilization, resetsAt } = info?.unifiedWindows?.five_hour ?? {};
  if (
    info?.status === "rejected" ||
    typeof utilization !== "number" ||
    typeof resetsAt !== "number"
  ) {
    return null;
  }
  return { usedPercent: Math.round(utilization * 100), resetsAtMs: resetsAt * 1000 };
};

export const lineAt = (hoursLeft: number): number => LINE_AT_RESET - LINE_PER_HOUR * hoursLeft;

export const roomOf = (reading: Reading, reservePercent: number, nowMs: number): Room => {
  const hoursLeft = (reading.resetsAtMs - nowMs) / HOUR_MS;
  if (hoursLeft <= 0) {
    return { kind: "wait", untilMs: nowMs + MINUTE_MS };
  }
  const planned = reading.usedPercent + reservePercent;
  if (hoursLeft <= WORK_HOURS && planned <= lineAt(hoursLeft)) {
    return { kind: "room" };
  }
  const opensAt = Math.min(WORK_HOURS, (LINE_AT_RESET - planned) / LINE_PER_HOUR);
  return {
    kind: "wait",
    untilMs: reading.resetsAtMs - Math.max(0, opensAt) * HOUR_MS + MINUTE_MS,
  };
};

export const reserveOf = (rises: readonly number[]): number => Math.max(LEAST_RESERVE, ...rises);

export const riseOf = (before: Reading, after: Reading): number | null =>
  before.resetsAtMs === after.resetsAtMs ? after.usedPercent - before.usedPercent : null;

export const hoursOf = (text: string): Hours | null => {
  const found = /^(\d{1,2})-(\d{1,2})$/u.exec(text);
  if (found === null) {
    return null;
  }
  const from = Number(found[1]);
  const to = Number(found[2]);
  return from > 23 || to > 23 || from === to ? null : { from, to };
};

export const minutesUntilOpen = (hours: Hours, minuteOfDay: number): number => {
  const from = hours.from * 60;
  const to = hours.to * 60;
  const open =
    from < to ? from <= minuteOfDay && minuteOfDay < to : from <= minuteOfDay || minuteOfDay < to;
  return open ? 0 : (from - minuteOfDay + DAY_MINUTES) % DAY_MINUTES;
};

export const acSleepOf = (pmsetCustom: string): number | null => {
  const section = /^AC Power:\n((?:[ \t].*(?:\n|$))*)/mu.exec(pmsetCustom)?.[1] ?? "";
  const value = /^\s+sleep\s+(\d+)/mu.exec(section)?.[1];
  return value === undefined ? null : Number(value);
};
