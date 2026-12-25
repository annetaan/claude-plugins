import { resolve } from "node:path";
import { pause } from "../../../scripts/clock.ts";
import { runOk } from "../../../scripts/command.ts";
import { start } from "../../../scripts/command-line.ts";
import { command, optional, type Form } from "../../../scripts/pure/arguments.ts";
import { KEEP, KEEP_DEFAULT, waitWhyOf, type RoomLine } from "../../../scripts/pure/room.ts";
import type { Output } from "../../../scripts/status.ts";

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

const FORM: Form<Output> = {
  script: "spare",
  lead: `Exit 1 is a usage error or an unexpected failure, with "spare: <message>" on stderr.`,
  commands: {
    wait: command({
      about: `Wait until the usage has room for a task. Runs room.sh check --keep <n> until it says room, and prints that line,
one JSON object, and exits 0:
{"status":"room","keep","fiveHour":{"usedPercent","resetsAt"},"sevenDay":{"usedPercent","resetsAt"}}
keep is the whole percent of the 7-day window left unused, 0 to 100, 10 without --keep. The 5-hour
window always leaves 20%. On a plan with no 5-hour limit fiveHour is null and the 7-day window alone
decides. While there is no room it prints one line per wait on stderr and looks again at the until
room.sh gives, or in an hour when that comes first.`,
      takes: {},
      flags: { "--keep": optional(KEEP) },
      run: (given) => waitForRoom(given["--keep"] ?? KEEP_DEFAULT),
    }),
  },
  tail: "",
};

start(import.meta.url, FORM);
