import { test } from "node:test";
import assert from "node:assert/strict";
import {
  keepArgsOf,
  keepOf,
  readingOf,
  roomOf,
  waitWhyOf,
  type Window,
} from "../plugins/annetaan/scripts/pure/room.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = 1_797_259_800_000;

const window = (usedPercent: number, left: number): Window => ({
  usedPercent,
  resetsAtMs: NOW + left,
});
const open5 = window(0, HOUR);
const open7 = window(0, DAY);

const at = (fiveHour: Window | null, sevenDay: Window, keep = 10, nowMs = NOW) =>
  roomOf({ fiveHour, sevenDay }, keep, nowMs);

test("at keep 10 the 5-hour window has room under 44% at 3 hours left, 56% at 2 and 68% at 1", () => {
  for (const [hours, line] of [
    [3, 44],
    [2, 56],
    [1, 68],
  ] as const) {
    assert.deepEqual(at(window(line - 1, hours * HOUR), open7), { kind: "room" }, `${hours} hours`);
    assert.equal(at(window(line, hours * HOUR), open7).kind, "wait", `${hours} hours`);
  }
});

test("right after its reset the 5-hour window has room at 19% and not at 20%", () => {
  assert.deepEqual(at(window(19, 5 * HOUR), open7), { kind: "room" });
  assert.equal(at(window(20, 5 * HOUR), open7).kind, "wait");
});

test("keep does not move the 5-hour line: with 1 hour left 67% has room and 68% not at any keep", () => {
  for (const keep of [0, 10, 50, 90]) {
    assert.deepEqual(at(window(67, HOUR), open7, keep), { kind: "room" }, `keep ${keep}`);
    assert.equal(at(window(68, HOUR), open7, keep).kind, "wait", `keep ${keep}`);
  }
});

test("62% at 2 hours left has room when its wait ends, and not a minute before", () => {
  const fiveHour = window(62, 2 * HOUR);
  const waits = at(fiveHour, open7);
  assert.ok(waits.kind === "wait");
  assert.ok(Math.abs(waits.untilMs - (fiveHour.resetsAtMs - 1.5 * HOUR + MINUTE)) < 1);
  assert.deepEqual(at(fiveHour, open7, 10, waits.untilMs), { kind: "room" });
  assert.equal(at(fiveHour, open7, 10, waits.untilMs - 2 * MINUTE).kind, "wait");
});

test("at keep 10 and 1 day left the 7-day window has room at 84% and not at 85%", () => {
  assert.deepEqual(at(open5, window(84, DAY)), { kind: "room" });
  assert.equal(at(open5, window(85, DAY)).kind, "wait");
});

test("right after its reset the 7-day window has room at 49% and not at 50%, at keep 10 and 20", () => {
  for (const keep of [10, 20]) {
    assert.deepEqual(at(open5, window(49, 7 * DAY), keep), { kind: "room" }, `keep ${keep}`);
    assert.equal(at(open5, window(50, 7 * DAY), keep).kind, "wait", `keep ${keep}`);
  }
});

test("60% at 7 days left has room when its wait ends, and not a minute before", () => {
  const sevenDay = window(60, 7 * DAY);
  const waits = at(open5, sevenDay);
  assert.ok(waits.kind === "wait");
  assert.ok(Math.abs(waits.untilMs - (sevenDay.resetsAtMs - 5.25 * DAY + MINUTE)) < 1);
  const fiveHourThen = { ...open5, resetsAtMs: waits.untilMs + HOUR };
  assert.deepEqual(at(fiveHourThen, sevenDay, 10, waits.untilMs), { kind: "room" });
  assert.equal(at(fiveHourThen, sevenDay, 10, waits.untilMs - 2 * MINUTE).kind, "wait");
});

test("at keep 50 and 60 the 7-day line is flat, and a window on it waits until its reset plus a minute", () => {
  for (const [keep, line] of [
    [50, 50],
    [60, 40],
  ] as const) {
    for (const left of [7 * DAY, 3 * DAY, HOUR]) {
      assert.deepEqual(at(open5, window(line - 1, left), keep), { kind: "room" });
      assert.deepEqual(at(open5, window(line, left), keep), {
        kind: "wait",
        untilMs: NOW + left + MINUTE,
      });
    }
  }
});

test("when both windows say no, the wait is the later of the two, whichever window that is", () => {
  for (const { five, seven, wait } of [
    { five: 60, seven: 80, wait: 6 * HOUR + MINUTE },
    { five: 68, seven: 79, wait: 2 * HOUR + MINUTE },
  ]) {
    const fiveHour = window(five, 3 * HOUR);
    const sevenDay = window(seven, 2 * DAY);
    assert.equal(at(fiveHour, open7).kind, "wait");
    assert.equal(at(open5, sevenDay).kind, "wait");
    const both = at(fiveHour, sevenDay);
    assert.ok(both.kind === "wait");
    assert.ok(Math.abs(both.untilMs - (NOW + wait)) < 1, `${both.untilMs - NOW} ms`);
  }
});

test("a reset that passed waits a minute, on either window", () => {
  assert.deepEqual(at(window(10, -HOUR), open7), { kind: "wait", untilMs: NOW + MINUTE });
  assert.deepEqual(at(open5, window(10, -HOUR)), { kind: "wait", untilMs: NOW + MINUTE });
});

test("at or above the end of its line a window waits until its reset plus a minute", () => {
  for (const used of [80, 97]) {
    assert.deepEqual(at(window(used, HOUR), open7), { kind: "wait", untilMs: NOW + HOUR + MINUTE });
  }
  for (const [used, keep] of [
    [90, 10],
    [97, 10],
    [95, 5],
  ] as const) {
    assert.deepEqual(at(open5, window(used, 3 * DAY), keep), {
      kind: "wait",
      untilMs: NOW + 3 * DAY + MINUTE,
    });
  }
});

test("keep moves the 7-day line: at keep 5 and 1 day left the 7-day window has room at 88% and not at 89%", () => {
  assert.deepEqual(at(open5, window(88, DAY), 5), { kind: "room" });
  assert.equal(at(open5, window(89, DAY), 5).kind, "wait");
});

test("with no 5-hour window the 7-day line alone decides", () => {
  for (const [line, left] of [
    [50, 7 * DAY],
    [85, DAY],
  ] as const) {
    assert.deepEqual(at(null, window(line - 1, left)), { kind: "room" }, `${line - 1}%`);
    const waits = at(null, window(line, left));
    assert.equal(waits.kind, "wait", `${line}%`);
    assert.deepEqual(waits, at(open5, window(line, left)), `${line}%`);
  }
});

test("waitWhyOf names only the 7-day window when there is no 5-hour one", () => {
  const line = {
    status: "wait",
    reason: "usage",
    keep: 10,
    until: new Date(NOW).toISOString(),
    sevenDay: { usedPercent: 85, resetsAt: "2026-12-20T00:00:00.000Z" },
  } as const;
  assert.equal(waitWhyOf({ ...line, fiveHour: null }), "no room (7-day 85%)");
  assert.equal(
    waitWhyOf({ ...line, fiveHour: { usedPercent: 89, resetsAt: "2026-12-17T13:00:00.000Z" } }),
    "no room (5-hour 89%, 7-day 85%)",
  );
});

test("keepOf takes a whole percent from 0 to 100 and nothing else", () => {
  assert.deepEqual(["0", "10", "100"].map(keepOf), [0, 10, 100]);
  for (const text of ["101", "-1", "5%", "x", "", "1000", " 5"]) {
    assert.equal(keepOf(text), null, text);
  }
});

test("keepArgsOf gives 10 without --keep and refuses anything but one --keep <n>", () => {
  assert.equal(keepArgsOf([]), 10);
  assert.equal(keepArgsOf(["--keep", "0"]), 0);
  for (const args of [["--keep"], ["--keep", "101"], ["--hours", "5"], ["--keep", "5", "x"]]) {
    assert.equal(keepArgsOf(args), null, args.join(" "));
  }
});

const CAPTURED =
  '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","unifiedWindows":{"five_hour":{"utilization":0.29,"resetsAt":1797399600,"status":"allowed"},"seven_day":{"utilization":0.51,"resetsAt":1797843600,"status":"allowed"}}}}';
const CAPTURED_NO_FIVE_HOUR =
  '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","rateLimitType":"seven_day","unifiedWindows":{"seven_day":{"utilization":0.01,"resetsAt":1797843600,"status":"allowed"}}}}';

const event = (info: unknown): string =>
  JSON.stringify({ type: "rate_limit_event", rate_limit_info: info });
const both = (utilization: unknown) => ({
  five_hour: { utilization, resetsAt: 1_797_399_600, status: "allowed" },
  seven_day: { utilization: 0.12, resetsAt: 1_797_843_600, status: "allowed" },
});
const stream = (...events: readonly string[]): string =>
  ['{"type":"system","subtype":"init"}', ...events, '{"type":"result","result":"ok"}', ""].join(
    "\n",
  );

test("readingOf reads the event captured on this machine into both windows", () => {
  assert.deepEqual(readingOf(stream(CAPTURED)), {
    fiveHour: { usedPercent: 29, resetsAtMs: 1_797_399_600_000 },
    sevenDay: { usedPercent: 51, resetsAtMs: 1_797_843_600_000 },
  });
});

test("readingOf reads an event with no five_hour key as a plan with no 5-hour limit", () => {
  assert.deepEqual(readingOf(stream(CAPTURED_NO_FIVE_HOUR)), {
    fiveHour: null,
    sevenDay: { usedPercent: 1, resetsAtMs: 1_797_843_600_000 },
  });
});

test("readingOf is null on a five_hour that is there but cannot be read", () => {
  const { five_hour, seven_day } = both(0.4);
  for (const broken of [
    null,
    {},
    { ...five_hour, utilization: "0.4" },
    { utilization: 0.4, status: "allowed" },
  ]) {
    const unifiedWindows = { five_hour: broken, seven_day };
    assert.equal(
      readingOf(stream(event({ status: "allowed", unifiedWindows }))),
      null,
      JSON.stringify(broken),
    );
  }
});

test("readingOf reads the last event of a stream", () => {
  assert.equal(
    readingOf(
      stream(
        event({ status: "allowed", unifiedWindows: both(0.5) }),
        event({ status: "allowed_warning", unifiedWindows: both(0.93) }),
      ),
    )?.fiveHour?.usedPercent,
    93,
  );
});

test("readingOf is null without an event, without a 7-day window, on a rejected one and on a string", () => {
  const { five_hour } = both(0.4);
  assert.equal(readingOf(""), null);
  assert.equal(readingOf(stream()), null);
  assert.equal(
    readingOf(stream(event({ status: "allowed", unifiedWindows: { five_hour } }))),
    null,
  );
  assert.equal(readingOf(stream(event({ status: "rejected", unifiedWindows: both(0.4) }))), null);
  assert.equal(readingOf(stream(event({ status: "allowed", unifiedWindows: both("0.4") }))), null);
  assert.equal(readingOf(stream(event({ status: "allowed" }))), null);
});
