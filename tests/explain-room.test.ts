import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acSleepOf,
  hoursOf,
  lineAt,
  minutesUntilOpen,
  readingOf,
  reserveOf,
  riseOf,
  roomOf,
  type Reading,
} from "../plugins/annetaan/skills/explain-decisions/scripts/pure/room.ts";

const HOUR = 3_600_000;
const MINUTE = 60_000;
const RESET = 1_797_259_800_000;

const at = (usedPercent: number): Reading => ({ usedPercent, resetsAtMs: RESET });
const room = (usedPercent: number, reserve: number, hoursLeft: number) =>
  roomOf(at(usedPercent), reserve, RESET - hoursLeft * HOUR);

test("the line rises from 50 at 2 hours left to 90 at the reset", () => {
  assert.deepEqual([2, 1.5, 1, 0.5, 0].map(lineAt), [50, 60, 70, 80, 90]);
});

test("at 2 hours left, 48% with a reserve of 2 is room and 49% is not", () => {
  assert.deepEqual(room(48, 2, 2), { kind: "room" });
  assert.equal(room(49, 2, 2).kind, "wait");
});

test("3 hours left waits until the 2-hour mark, even at 0%", () => {
  assert.deepEqual(room(0, 2, 3), { kind: "wait", untilMs: RESET - 2 * HOUR + MINUTE });
});

test("60% at 2 hours left waits inside the same window, and has room when the wait ends", () => {
  const waits = room(60, 2, 2);
  assert.ok(waits.kind === "wait");
  assert.ok(waits.untilMs < RESET);
  assert.ok(Math.abs(waits.untilMs - (RESET - 1.4 * HOUR + MINUTE)) < 1);
  assert.deepEqual(roomOf(at(60), 2, waits.untilMs), { kind: "room" });
  assert.equal(roomOf(at(60), 2, waits.untilMs - 2 * MINUTE).kind, "wait");
});

test("89% waits until a minute after the reset, and a reset that passed until a minute from now", () => {
  assert.deepEqual(room(89, 2, 1), { kind: "wait", untilMs: RESET + MINUTE });
  assert.deepEqual(roomOf(at(10), 2, RESET + HOUR), {
    kind: "wait",
    untilMs: RESET + HOUR + MINUTE,
  });
});

test("a run of simulated issues never ends above the line", () => {
  for (const startUsed of [0, 30, 47, 48, 60, 87]) {
    for (const rises of [[1], [2], [0, 2, 1]]) {
      let now = RESET - 3 * HOUR;
      let used = startUsed;
      let before: Reading | null = null;
      const seen: number[] = [];
      let done = 0;
      while (now < RESET) {
        const reading = at(used);
        const rise = before === null ? null : riseOf(before, reading);
        before = null;
        if (rise !== null) {
          seen.push(rise);
        }
        const found = roomOf(reading, reserveOf(seen), now);
        if (found.kind === "wait") {
          assert.ok(found.untilMs > now);
          now = found.untilMs;
          continue;
        }
        before = reading;
        used += rises[done % rises.length] ?? 0;
        done += 1;
        now += MINUTE / 2;
        assert.ok(
          used <= lineAt((RESET - now) / HOUR),
          `${used}% is over the line after ${done} issues from ${startUsed}%`,
        );
      }
      assert.ok(done > 0, `no issue ran from ${startUsed}%`);
    }
  }
});

test("the reserve is the largest rise, at least 2, and a rise across windows is none", () => {
  assert.equal(reserveOf([]), 2);
  assert.equal(reserveOf([1, 5, 3]), 5);
  assert.equal(riseOf(at(40), at(43)), 3);
  assert.equal(riseOf(at(40), { usedPercent: 2, resetsAtMs: RESET + 5 * HOUR }), null);
});

const event = (info: unknown): string =>
  JSON.stringify({ type: "rate_limit_event", rate_limit_info: info });
const windows = (utilization: unknown) => ({
  five_hour: { utilization, resetsAt: RESET / 1000, status: "allowed" },
  seven_day: { utilization: 0.12, resetsAt: 1_797_843_600, status: "allowed" },
});
const stream = (...events: readonly string[]): string =>
  ['{"type":"system","subtype":"init"}', ...events, '{"type":"result","result":"ok"}', ""].join(
    "\n",
  );

test("readingOf reads the last event of a stream", () => {
  assert.deepEqual(
    readingOf(
      stream(
        event({ status: "allowed", unifiedWindows: windows(0.5) }),
        event({ status: "allowed_warning", unifiedWindows: windows(0.93) }),
      ),
    ),
    at(93),
  );
  assert.equal(
    readingOf(stream(event({ status: "allowed", unifiedWindows: windows(0.57) })))?.usedPercent,
    57,
  );
});

test("readingOf is null without an event, on a rejected one and on a field of another type", () => {
  assert.equal(readingOf(""), null);
  assert.equal(readingOf(stream()), null);
  assert.equal(
    readingOf(stream(event({ status: "rejected", unifiedWindows: windows(0.4) }))),
    null,
  );
  assert.equal(
    readingOf(stream(event({ status: "allowed", unifiedWindows: windows("0.4") }))),
    null,
  );
  assert.equal(readingOf(stream(event({ status: "allowed" }))), null);
});

test("hoursOf takes two different whole hours", () => {
  assert.deepEqual(hoursOf("22-7"), { from: 22, to: 7 });
  assert.deepEqual(hoursOf("0-23"), { from: 0, to: 23 });
  for (const text of ["", "22", "7-7", "24-7", "22-24", "22:30-7", "a-b", "-1-7"]) {
    assert.equal(hoursOf(text), null, text);
  }
});

test("minutesUntilOpen counts over midnight and within a day", () => {
  const night = { from: 22, to: 7 };
  assert.equal(minutesUntilOpen(night, 22 * 60), 0);
  assert.equal(minutesUntilOpen(night, 0), 0);
  assert.equal(minutesUntilOpen(night, 7 * 60 - 1), 0);
  assert.equal(minutesUntilOpen(night, 7 * 60), 15 * 60);
  assert.equal(minutesUntilOpen(night, 22 * 60 - 1), 1);
  const day = { from: 9, to: 17 };
  assert.equal(minutesUntilOpen(day, 12 * 60), 0);
  assert.equal(minutesUntilOpen(day, 17 * 60), 16 * 60);
  assert.equal(minutesUntilOpen(day, 8 * 60), 60);
});

test("acSleepOf reads the sleep under AC Power and not the one on battery", () => {
  const battery = "Battery Power:\n displaysleep         10\n sleep                5\n";
  const ac =
    "AC Power:\n displaysleep         180\n sleep                0\n disksleep            10\n";
  assert.equal(acSleepOf(battery + ac), 0);
  assert.equal(acSleepOf(ac + battery), 0);
  assert.equal(acSleepOf(battery), null);
  assert.equal(acSleepOf("AC Power:\n displaysleep 180\nBattery Power:\n sleep 5\n"), null);
});
