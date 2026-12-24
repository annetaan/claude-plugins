import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run, type RunResult } from "./command.ts";
import { keepArgsOf, readingOf, roomOf, type Reading, type Window } from "./pure/room.ts";
import { ended, entry, statusLine, UsageError } from "./status.ts";

const USAGE = `usage: room.sh check [--keep <n>]    whether a task may start now, from the 5-hour and 7-day usage windows

Prints one JSON object and exits 0. Exit 1 is a usage error or an unexpected failure.

check   reads the usage once, from a small claude call, and prints one of
        {"status":"room","keep","fiveHour":W,"sevenDay":W}
        {"status":"wait","reason":"usage","keep","until","fiveHour":W,"sevenDay":W}
        {"status":"wait","reason":"unread","keep","until"}
        with W = {"usedPercent","resetsAt"}. On a plan with no 5-hour limit fiveHour is null and the 7-day
        window alone decides. keep is the whole percent of the 7-day window left unused, 0 to 100, 10 without
        --keep. A task may start when every window the plan has is under its line. A line runs straight from
        right after a reset to just before the next: the 5-hour one from 20% to 80%, whatever keep is, and the
        7-day one from 50% to 100% less keep, or flat at 100% less keep when keep is 50 or more. usage: a
        window is over its line, and until is the earliest time every window can be under. unread: no usage
        could be read, and until is 10 minutes from now. until is when to look again, not a promise of room.
        Times are ISO 8601.
`;

const MINUTE_MS = 60_000;
const RETRY_MINUTES = 10;

const readUsage = (): Reading | null => {
  const cwd = mkdtempSync(join(tmpdir(), "room-check-"));
  try {
    const result = run(
      [
        "claude",
        "-p",
        "Reply with: ok",
        "--model",
        "haiku",
        "--tools",
        "",
        "--strict-mcp-config",
        "--setting-sources",
        "",
        "--no-session-persistence",
        "--output-format",
        "stream-json",
        "--verbose",
      ],
      { cwd, timeoutMs: MINUTE_MS },
    );
    return result.code === 0 ? readingOf(result.stdout) : null;
  } finally {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
};

const iso = (ms: number): string => new Date(ms).toISOString();

const windowLine = (window: Window) => ({
  usedPercent: window.usedPercent,
  resetsAt: iso(window.resetsAtMs),
});

const check = (keep: number): string => {
  const reading = readUsage();
  const nowMs = Date.now();
  if (reading === null) {
    return statusLine({
      status: "wait",
      reason: "unread",
      keep,
      until: iso(nowMs + RETRY_MINUTES * MINUTE_MS),
    });
  }
  const windows = {
    fiveHour: reading.fiveHour === null ? null : windowLine(reading.fiveHour),
    sevenDay: windowLine(reading.sevenDay),
  };
  const room = roomOf(reading, keep, nowMs);
  return room.kind === "room"
    ? statusLine({ status: "room", keep, ...windows })
    : statusLine({ status: "wait", reason: "usage", keep, until: iso(room.untilMs), ...windows });
};

const main = (argv: readonly string[]): string => {
  const [command, ...rest] = argv;
  if (command !== "check") {
    throw new UsageError(command === undefined ? "" : `unknown subcommand: ${command}`);
  }
  const keep = keepArgsOf(rest);
  if (keep === null) {
    throw new UsageError("check takes only --keep <n>, a whole percent from 0 to 100");
  }
  return check(keep);
};

export const room = (args: readonly string[]): RunResult => ended("room", USAGE, main, args);

entry(import.meta.url, "room", USAGE, main);
