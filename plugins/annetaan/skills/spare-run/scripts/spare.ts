import { resolve } from "node:path";
import { pause } from "../../../scripts/clock.ts";
import { runOk } from "../../../scripts/open-issues.ts";
import { keepArgsOf, waitWhyOf, type RoomLine } from "../../../scripts/pure/room.ts";
import { entry, UsageError } from "../../../scripts/status.ts";

const USAGE = `usage: spare.sh wait [--keep <n>]    wait until the usage has room for a task

wait    runs room.sh check --keep <n> until it says room, and prints that line, one JSON object, and exits 0:
        {"status":"room","keep","fiveHour":{"usedPercent","resetsAt"},"sevenDay":{"usedPercent","resetsAt"}}
        keep is the whole percent of the 7-day window left unused, 0 to 100, 10 without --keep. The 5-hour
        window always leaves 20%. On a plan with no 5-hour limit fiveHour is null and the 7-day window alone
        decides. While there is no room it prints one line per wait on stderr and looks again at the until
        room.sh gives, or in an hour when that comes first.
Exit 1 is a usage error or an unexpected failure, with "spare: <message>" on stderr.
`;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const ROOM = resolve(import.meta.dirname, "../../../scripts/room.sh");

const waitUntil = (why: string, untilMs: number): void => {
  process.stderr.write(`${why}: waiting until ${new Date(untilMs).toLocaleString()}\n`);
  for (let now = Date.now(); now < untilMs; now = Date.now()) {
    pause(Math.min(MINUTE_MS, untilMs - now));
  }
};

const waitForRoom = (keep: number): string => {
  for (;;) {
    const printed = runOk([ROOM, "check", "--keep", String(keep)]);
    const room = JSON.parse(printed) as RoomLine;
    if (room.status === "room") {
      return printed;
    }
    waitUntil(waitWhyOf(room), Math.min(Date.parse(room.until), Date.now() + HOUR_MS));
  }
};

const main = (argv: readonly string[]): string => {
  const [command, ...rest] = argv;
  if (command !== "wait") {
    throw new UsageError(command === undefined ? "" : `unknown subcommand: ${command}`);
  }
  const keep = keepArgsOf(rest);
  if (keep === null) {
    throw new UsageError("wait takes only --keep <n>, a whole percent from 0 to 100");
  }
  return waitForRoom(keep);
};

entry(import.meta.url, "spare", USAGE, main);
