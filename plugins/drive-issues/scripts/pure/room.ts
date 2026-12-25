export type Window = { readonly usedPercent: number; readonly resetsAtMs: number };
export type Reading = { readonly fiveHour: Window | null; readonly sevenDay: Window };
export type Room = { readonly kind: "room" } | { readonly kind: "wait"; readonly untilMs: number };

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

type Line = {
  readonly startPercent: number;
  readonly endPercent: number;
  readonly lengthMs: number;
};

const FIVE_HOUR_LINE: Line = { startPercent: 20, endPercent: 80, lengthMs: 5 * HOUR_MS };

const sevenDayLineOf = (keep: number): Line => {
  const endPercent = 100 - keep;
  return { startPercent: Math.min(50, endPercent), endPercent, lengthMs: 7 * DAY_MS };
};

type RawWindow = { readonly utilization?: unknown; readonly resetsAt?: unknown };

type RateLimitEvent = {
  readonly type?: unknown;
  readonly rate_limit_info?: {
    readonly status?: unknown;
    readonly unifiedWindows?: {
      readonly five_hour?: RawWindow | null;
      readonly seven_day?: RawWindow | null;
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

const windowOf = (raw: RawWindow | null | undefined): Window | null => {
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
  const { five_hour, seven_day } = info.unifiedWindows ?? {};
  const sevenDay = windowOf(seven_day);
  if (sevenDay === null) {
    return null;
  }
  if (five_hour === undefined) {
    return { fiveHour: null, sevenDay };
  }
  const fiveHour = windowOf(five_hour);
  return fiveHour === null ? null : { fiveHour, sevenDay };
};

export type Percent = { readonly usedPercent: number };
export type WindowLine = Percent & { readonly resetsAt: string };
export type RoomLine =
  | {
      readonly status: "room";
      readonly keep: number;
      readonly fiveHour: WindowLine | null;
      readonly sevenDay: WindowLine;
    }
  | {
      readonly status: "wait";
      readonly reason: "usage";
      readonly keep: number;
      readonly until: string;
      readonly fiveHour: WindowLine | null;
      readonly sevenDay: WindowLine;
    }
  | {
      readonly status: "wait";
      readonly reason: "unread";
      readonly keep: number;
      readonly until: string;
    };

export const waitWhyOf = (line: RoomLine & { readonly status: "wait" }): string => {
  if (line.reason === "unread") {
    return "cannot read the usage";
  }
  const fiveHour = line.fiveHour === null ? "" : `5-hour ${line.fiveHour.usedPercent}%, `;
  return `no room (${fiveHour}7-day ${line.sevenDay.usedPercent}%)`;
};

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

const opensAt = (window: Window, line: Line, nowMs: number): number => {
  const leftMs = window.resetsAtMs - nowMs;
  if (leftMs <= 0) {
    return nowMs + MINUTE_MS;
  }
  const rise = line.endPercent - line.startPercent;
  if (window.usedPercent < line.endPercent - (rise * leftMs) / line.lengthMs) {
    return nowMs;
  }
  const percentToEnd = line.endPercent - window.usedPercent;
  const opensBeforeResetMs = percentToEnd > 0 ? (percentToEnd * line.lengthMs) / rise : 0;
  return window.resetsAtMs - opensBeforeResetMs + MINUTE_MS;
};

export const roomOf = (reading: Reading, keep: number, nowMs: number): Room => {
  const sevenDayOpensAt = opensAt(reading.sevenDay, sevenDayLineOf(keep), nowMs);
  const untilMs =
    reading.fiveHour === null
      ? sevenDayOpensAt
      : Math.max(opensAt(reading.fiveHour, FIVE_HOUR_LINE, nowMs), sevenDayOpensAt);
  return untilMs === nowMs ? { kind: "room" } : { kind: "wait", untilMs };
};
