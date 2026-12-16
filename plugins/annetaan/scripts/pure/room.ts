export type Window = { readonly usedPercent: number; readonly resetsAtMs: number };
export type Reading = { readonly fiveHour: Window; readonly sevenDay: Window };
export type Room = { readonly kind: "room" } | { readonly kind: "wait"; readonly untilMs: number };

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const FIVE_HOUR_RISE_PER_HOUR = 20;
const SEVEN_DAY_RISE_PER_DAY = 14;

type RawWindow = { readonly utilization?: unknown; readonly resetsAt?: unknown };

type RateLimitEvent = {
  readonly type?: unknown;
  readonly rate_limit_info?: {
    readonly status?: unknown;
    readonly unifiedWindows?: {
      readonly five_hour?: RawWindow;
      readonly seven_day?: RawWindow;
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

const windowOf = (raw: RawWindow | undefined): Window | null => {
  const { utilization, resetsAt } = raw ?? {};
  return typeof utilization === "number" && typeof resetsAt === "number"
    ? { usedPercent: Math.round(utilization * 100), resetsAtMs: resetsAt * 1000 }
    : null;
};

export const readingOf = (streamJson: string): Reading | null => {
  const info = streamJson
    .split("\n")
    .flatMap((line) => eventOf(line) ?? [])
    .at(-1)?.rate_limit_info;
  if (info === undefined || info.status === "rejected") {
    return null;
  }
  const fiveHour = windowOf(info.unifiedWindows?.five_hour);
  const sevenDay = windowOf(info.unifiedWindows?.seven_day);
  return fiveHour === null || sevenDay === null ? null : { fiveHour, sevenDay };
};

type Percent = { readonly usedPercent: number };
export type RoomLine =
  | { readonly status: "room"; readonly keep: number }
  | {
      readonly status: "wait";
      readonly reason: "usage";
      readonly keep: number;
      readonly until: string;
      readonly fiveHour: Percent;
      readonly sevenDay: Percent;
    }
  | {
      readonly status: "wait";
      readonly reason: "unread";
      readonly keep: number;
      readonly until: string;
    };

export const waitWhyOf = (line: RoomLine & { readonly status: "wait" }): string =>
  line.reason === "usage"
    ? `no room (5-hour ${line.fiveHour.usedPercent}%, 7-day ${line.sevenDay.usedPercent}%)`
    : "cannot read the usage";

export const KEEP_DEFAULT = 10;

export const keepOf = (text: string): number | null => {
  if (!/^\d{1,3}$/u.test(text)) {
    return null;
  }
  const keep = Number(text);
  return keep > 100 ? null : keep;
};

export const keepArgsOf = (args: readonly string[]): number | null => {
  if (args.length === 0) {
    return KEEP_DEFAULT;
  }
  const [flag, value] = args;
  return args.length === 2 && flag === "--keep" ? keepOf(value ?? "") : null;
};

const opensAt = (
  window: Window,
  top: number,
  risePerUnit: number,
  unitMs: number,
  nowMs: number,
): number => {
  const unitsLeft = (window.resetsAtMs - nowMs) / unitMs;
  if (unitsLeft <= 0) {
    return nowMs + MINUTE_MS;
  }
  if (window.usedPercent < top - risePerUnit * unitsLeft) {
    return nowMs;
  }
  const unitsBefore = Math.max(0, (top - window.usedPercent) / risePerUnit);
  return window.resetsAtMs - unitsBefore * unitMs + MINUTE_MS;
};

export const fiveHourOpensAt = (window: Window, keep: number, nowMs: number): number =>
  opensAt(window, 100 - keep, FIVE_HOUR_RISE_PER_HOUR, HOUR_MS, nowMs);

export const sevenDayOpensAt = (window: Window, keep: number, nowMs: number): number =>
  opensAt(window, 100 - keep, SEVEN_DAY_RISE_PER_DAY, DAY_MS, nowMs);

export const roomOf = (reading: Reading, keep: number, nowMs: number): Room => {
  const untilMs = Math.max(
    fiveHourOpensAt(reading.fiveHour, keep, nowMs),
    sevenDayOpensAt(reading.sevenDay, keep, nowMs),
  );
  return untilMs === nowMs ? { kind: "room" } : { kind: "wait", untilMs };
};
