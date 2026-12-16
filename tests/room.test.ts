import { test } from "node:test";
import assert from "node:assert/strict";
import {
  keepArgsOf,
  keepOf,
  readingOf,
  roomOf,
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

const at = (fiveHour: Window, sevenDay: Window, keep = 10, nowMs = NOW) =>
  roomOf({ fiveHour, sevenDay }, keep, nowMs);

test("at keep 10 and 2 hours left the 5-hour window has room at 49% and not at 50%", () => {
  assert.deepEqual(at(window(49, 2 * HOUR), open7), { kind: "room" });
  assert.equal(at(window(50, 2 * HOUR), open7).kind, "wait");
});

test("at keep 10 and 4.5 hours left 0% waits until 4.5 hours before the reset plus a minute, with room then", () => {
  const fiveHour = window(0, 4.5 * HOUR);
  const waits = at(fiveHour, open7);
  assert.deepEqual(waits, { kind: "wait", untilMs: fiveHour.resetsAtMs - 4.5 * HOUR + MINUTE });
  assert.deepEqual(at(fiveHour, open7, 10, NOW + MINUTE), { kind: "room" });
});

test("60% at 2 hours left has room when its wait ends, and not a minute before", () => {
  const fiveHour = window(60, 2 * HOUR);
  const waits = at(fiveHour, open7);
  assert.ok(waits.kind === "wait");
  assert.ok(Math.abs(waits.untilMs - (fiveHour.resetsAtMs - 1.5 * HOUR + MINUTE)) < 1);
  assert.deepEqual(at(fiveHour, open7, 10, waits.untilMs), { kind: "room" });
  assert.equal(at(fiveHour, open7, 10, waits.untilMs - 2 * MINUTE).kind, "wait");
});

test("at keep 10 and 1 day left the 7-day window has room at 75% and not at 76%", () => {
  assert.deepEqual(at(open5, window(75, DAY)), { kind: "room" });
  assert.equal(at(open5, window(76, DAY)).kind, "wait");
});

test("at keep 10 and 7 days left 0% waits until 90/14 days before the reset plus a minute", () => {
  const sevenDay = window(0, 7 * DAY);
  const waits = at(open5, sevenDay);
  assert.ok(waits.kind === "wait");
  assert.ok(Math.abs(waits.untilMs - (sevenDay.resetsAtMs - (90 / 14) * DAY + MINUTE)) < 1);
});

test("when both windows say no, the wait is the later of the two", () => {
  const fiveHour = window(40, 3 * HOUR);
  const sevenDay = window(80, 2 * DAY);
  const fiveOnly = at(fiveHour, open7);
  const sevenOnly = at(open5, sevenDay);
  const both = at(fiveHour, sevenDay);
  assert.ok(fiveOnly.kind === "wait" && sevenOnly.kind === "wait" && both.kind === "wait");
  assert.ok(sevenOnly.untilMs > fiveOnly.untilMs);
  assert.equal(both.untilMs, sevenOnly.untilMs);
  assert.deepEqual(at(window(50, 5 * HOUR), window(77, DAY)), {
    kind: "wait",
    untilMs: NOW + 3 * HOUR + MINUTE,
  });
});

test("a reset that passed waits a minute, on either window", () => {
  assert.deepEqual(at(window(10, -HOUR), open7), { kind: "wait", untilMs: NOW + MINUTE });
  assert.deepEqual(at(open5, window(10, -HOUR)), { kind: "wait", untilMs: NOW + MINUTE });
});

test("at or above the top waits until that window's reset plus a minute", () => {
  for (const used of [90, 97]) {
    assert.deepEqual(at(window(used, HOUR), open7), { kind: "wait", untilMs: NOW + HOUR + MINUTE });
    assert.deepEqual(at(open5, window(used, 3 * DAY)), {
      kind: "wait",
      untilMs: NOW + 3 * DAY + MINUTE,
    });
  }
  assert.deepEqual(at(window(95, HOUR), open7, 5), { kind: "wait", untilMs: NOW + HOUR + MINUTE });
});

test("keep moves the lines: at keep 0 and 2 hours left 59% has room and 60% not", () => {
  assert.deepEqual(at(window(59, 2 * HOUR), open7, 0), { kind: "room" });
  assert.equal(at(window(60, 2 * HOUR), open7, 0).kind, "wait");
});

test("keep moves the lines: at keep 5 and 1 day left the 7-day window has room at 80% and not at 81%", () => {
  assert.deepEqual(at(open5, window(80, DAY), 5), { kind: "room" });
  assert.equal(at(open5, window(81, DAY), 5).kind, "wait");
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

test("readingOf reads the last event of a stream", () => {
  assert.equal(
    readingOf(
      stream(
        event({ status: "allowed", unifiedWindows: both(0.5) }),
        event({ status: "allowed_warning", unifiedWindows: both(0.93) }),
      ),
    )?.fiveHour.usedPercent,
    93,
  );
});

test("readingOf is null without an event, without a window, on a rejected one and on a string", () => {
  const { five_hour, seven_day } = both(0.4);
  assert.equal(readingOf(""), null);
  assert.equal(readingOf(stream()), null);
  assert.equal(
    readingOf(stream(event({ status: "allowed", unifiedWindows: { five_hour } }))),
    null,
  );
  assert.equal(
    readingOf(stream(event({ status: "allowed", unifiedWindows: { seven_day } }))),
    null,
  );
  assert.equal(readingOf(stream(event({ status: "rejected", unifiedWindows: both(0.4) }))), null);
  assert.equal(readingOf(stream(event({ status: "allowed", unifiedWindows: both("0.4") }))), null);
  assert.equal(readingOf(stream(event({ status: "allowed" }))), null);
});
