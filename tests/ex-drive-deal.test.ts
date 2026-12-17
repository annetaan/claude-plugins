import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dealt,
  needsReading,
  PASSED_LIMIT_MS,
  READING_FRESH_MS,
  type LeftIssue,
  type Member,
  type RunStart,
  type Weekly,
} from "../plugins/annetaan/skills/ex-drive/scripts/pure/deal.ts";

const NOW = Date.parse("2026-12-17T12:00:00Z");

const URL = "https://github.com/o/r/issues";

const run = (issue: number): RunStart => ({ kind: "workflow", issue, url: `${URL}/${issue}` });

const weekly = (leftPercent: number, agoMs = 0): Weekly => ({
  leftPercent,
  readAtMs: NOW - agoMs,
});

type Read = Member & { readonly weekly: Weekly };

const member = (login: string, free: number, left: number, agoMs = 0): Read => ({
  login,
  free,
  weekly: weekly(left, agoMs),
});

const numbers = (starts: readonly RunStart[]): readonly number[] => starts.map((s) => s.issue);

const toOther = (issue: number, to: string): LeftIssue => ({
  issue,
  url: `${URL}/${issue}`,
  why: "order",
  to,
});

const unread = (issue: number, of: readonly string[]): LeftIssue => ({
  issue,
  url: `${URL}/${issue}`,
  why: "reading",
  of,
});

const NONE: ReadonlyMap<number, number> = new Map();

const ago = (ms: number): number => NOW - ms;

test("the member with the least left takes as many as its free slots, then the next one", () => {
  const shared = [1, 2, 3, 4, 5].map(run);
  const [alice, bob, carol] = [
    member("alice", 2, 60),
    member("bob", 2, 25),
    member("carol", 1, 40),
  ];
  const bobs = dealt(shared, bob, [alice, carol], NONE, NOW);
  assert.deepEqual(numbers(bobs.starts), [1, 2]);
  assert.deepEqual(bobs.left, [toOther(3, "carol"), toOther(4, "alice"), toOther(5, "alice")]);
  const carols = dealt(shared, carol, [alice, bob], NONE, NOW);
  assert.deepEqual(numbers(carols.starts), [3]);
  const alices = dealt(shared, alice, [bob, carol], NONE, NOW);
  assert.deepEqual(numbers(alices.starts), [4, 5]);
  assert.deepEqual(alices.left, [toOther(1, "bob"), toOther(2, "bob"), toOther(3, "carol")]);
  assert.deepEqual(
    [...alices.passed],
    [
      [1, NOW],
      [2, NOW],
      [3, NOW],
    ],
  );
});

test("equal percents go by login, case-insensitively", () => {
  const [upper, lower] = [member("Bob", 1, 40), member("alice", 1, 40)];
  assert.deepEqual(numbers(dealt([run(1)], lower, [upper], NONE, NOW).starts), [1]);
  assert.deepEqual(dealt([run(1)], upper, [lower], NONE, NOW), {
    starts: [],
    left: [toOther(1, "alice")],
    passed: new Map([[1, NOW]]),
  });
});

test("a missing reading or one older than 10 minutes starts nothing and names the members", () => {
  const self = member("me", 2, 5);
  const others: readonly Member[] = [
    { login: "never", free: 1, weekly: null },
    member("old", 1, 90, READING_FRESH_MS + 1),
    member("fresh", 1, 90, READING_FRESH_MS),
  ];
  const deal = dealt([run(1), run(2)], self, others, new Map([[2, ago(60_000)]]), NOW);
  assert.deepEqual(deal.starts, []);
  assert.deepEqual(deal.left, [unread(1, ["never", "old"]), unread(2, ["never", "old"])]);
  assert.deepEqual(
    deal.passed,
    new Map([
      [1, NOW],
      [2, ago(60_000)],
    ]),
  );
  const fresh = dealt([run(1), run(2)], self, others.slice(2), NONE, NOW);
  assert.deepEqual(numbers(fresh.starts), [1, 2]);
});

test("an issue passed over for 15 minutes starts whatever the order or the readings say", () => {
  const self = member("me", 1, 90);
  const shared = [run(1), run(2), run(3)];
  const passed = new Map([
    [1, ago(PASSED_LIMIT_MS - 1)],
    [2, ago(PASSED_LIMIT_MS)],
    [9, ago(1)],
  ]);
  const kept = new Map([
    [1, ago(PASSED_LIMIT_MS - 1)],
    [3, NOW],
    [9, ago(1)],
  ]);
  const ordered = dealt(shared, self, [member("less", 3, 10)], passed, NOW);
  assert.deepEqual(numbers(ordered.starts), [2]);
  assert.deepEqual(ordered.left, [toOther(1, "less"), toOther(3, "less")]);
  assert.deepEqual(ordered.passed, kept);
  const blind = dealt(shared, self, [{ login: "x", free: 1, weekly: null }], passed, NOW);
  assert.deepEqual(numbers(blind.starts), [2]);
  assert.deepEqual(blind.left, [unread(1, ["x"]), unread(3, ["x"])]);
  assert.deepEqual(blind.passed, kept);
  const mine = dealt(
    [run(1), run(2)],
    member("me", 1, 5),
    [member("more", 1, 50)],
    new Map([[2, ago(PASSED_LIMIT_MS)]]),
    NOW,
  );
  assert.deepEqual(numbers(mine.starts), [2]);
  assert.deepEqual(mine.left, []);
  assert.deepEqual(mine.passed, new Map());
  const full = dealt(shared, member("me", 0, 90), [member("less", 3, 10)], passed, NOW);
  assert.deepEqual(full.starts, []);
});

test("with no other candidate every issue that fits starts", () => {
  const deal = dealt([run(1), run(2)], member("me", 2, 40), [], NONE, NOW);
  assert.deepEqual(numbers(deal.starts), [1, 2]);
  assert.deepEqual(deal.left, []);
  assert.deepEqual(deal.passed, new Map());
});

const random = (seed: number): (() => number) => {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
};

test("every drive deals the same list to the same members", () => {
  for (let seed = 1; seed <= 500; seed++) {
    const r = random(seed);
    const members = Array.from({ length: 1 + Math.floor(r() * 5) }, (_, i) =>
      member(
        `${r() < 0.5 ? "M" : "m"}${i}`,
        1 + Math.floor(r() * 3),
        Math.floor(r() * 6) * 10,
        Math.floor(r() * READING_FRESH_MS),
      ),
    );
    const slots = members.reduce((sum, m) => sum + m.free, 0);
    const shared = Array.from({ length: Math.floor(r() * (slots + 1)) }, (_, i) => run(i + 1));
    const starts = members.flatMap((self) => {
      const others = members.filter((m) => m !== self).toSorted(() => r() - 0.5);
      const deal = dealt(shared, self, others, NONE, NOW);
      assert.ok(deal.starts.length <= self.free, `seed ${seed}: ${self.login} is over its slots`);
      return numbers(deal.starts);
    });
    assert.deepEqual(
      starts.toSorted((a, b) => a - b),
      numbers(shared),
      `seed ${seed}`,
    );
  }
});

test("a reading is needed only with a free slot while ex-deps runs, and not while held", () => {
  const old = weekly(40, READING_FRESH_MS + 1);
  assert.equal(needsReading(1, "going", null, null, NOW), true);
  assert.equal(needsReading(1, "going", old, null, NOW), true);
  assert.equal(needsReading(1, "going", weekly(40, READING_FRESH_MS), null, NOW), false);
  assert.equal(needsReading(0, "going", null, null, NOW), false);
  assert.equal(needsReading(1, "pick", null, null, NOW), false);
  assert.equal(needsReading(1, "start", null, null, NOW), false);
  assert.equal(needsReading(1, "going", null, "2026-12-17T13:00:00+00:00", NOW), false);
});
