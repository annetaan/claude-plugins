import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dealt,
  needsReading,
  PASSED_LIMIT_MS,
  READING_FRESH_MS,
  spareOf,
  type LeftIssue,
  type Member,
  type RunStart,
  type Weekly,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/deal.ts";

const NOW = Date.parse("2026-12-17T12:00:00Z");

const HOUR_MS = 3_600_000;

const URL = "https://github.com/o/r/issues";

const run = (issue: number): RunStart => ({
  kind: "run",
  issue,
  url: `${URL}/${issue}`,
  skill: "annetaan:ex-workflow",
  args: "",
});

type Reading = { readonly resetsInMs?: number; readonly keep?: number; readonly agoMs?: number };

const weekly = (
  usedPercent: number,
  { resetsInMs = 24 * HOUR_MS, keep = 10, agoMs = 0 }: Reading = {},
): Weekly => ({
  usedPercent,
  resetsAtMs: NOW + resetsInMs,
  keep,
  readAtMs: NOW - agoMs,
});

type Read = Member & { readonly weekly: Weekly };

const member = (login: string, free: number, used: number, reading: Reading = {}): Read => ({
  login,
  free,
  weekly: weekly(used, reading),
  missingSkills: [],
});

const numbers = (starts: readonly RunStart[]): readonly number[] => starts.map((s) => s.issue);

const toOther = (issue: number, to: string): LeftIssue => ({
  issue,
  url: `${URL}/${issue}`,
  to,
});

const NONE: ReadonlyMap<number, number> = new Map();

const ago = (ms: number): number => NOW - ms;

test("the member with the most spare takes as many as its free slots, then the next one", () => {
  const shared = [1, 2, 3, 4, 5].map(run);
  const [alice, bob, carol] = [
    member("alice", 2, 30),
    member("bob", 2, 65),
    member("carol", 1, 50),
  ];
  const bobs = dealt(shared, bob, [alice, carol], NONE, NOW);
  assert.deepEqual(numbers(bobs.starts), [4, 5]);
  assert.deepEqual(bobs.left, [toOther(1, "alice"), toOther(2, "alice"), toOther(3, "carol")]);
  const carols = dealt(shared, carol, [alice, bob], NONE, NOW);
  assert.deepEqual(numbers(carols.starts), [3]);
  const alices = dealt(shared, alice, [bob, carol], NONE, NOW);
  assert.deepEqual(numbers(alices.starts), [1, 2]);
  assert.deepEqual(alices.left, [toOther(3, "carol"), toOther(4, "bob"), toOther(5, "bob")]);
  assert.deepEqual(
    [...alices.passed],
    [
      [3, NOW],
      [4, NOW],
      [5, NOW],
    ],
  );
});

test("the issue's example: 50% used 1.7 hours before the reset goes before 0% used 3.5 days before", () => {
  const m1 = member("m1", 1, 0, { resetsInMs: 3.5 * 24 * HOUR_MS });
  const m2 = member("m2", 1, 50, { resetsInMs: 1.7 * HOUR_MS });
  assert.deepEqual(
    [spareOf(m1.weekly).toFixed(2), spareOf(m2.weekly).toFixed(2)],
    ["1.07", "23.53"],
  );
  assert.deepEqual(dealt([run(1), run(2)], m1, [m2], NONE, NOW).left, [toOther(1, "m2")]);
  assert.deepEqual(numbers(dealt([run(1), run(2)], m2, [m1], NONE, NOW).starts), [1]);
});

test("a reading less than an hour before its reset, or past it, divides by one hour", () => {
  assert.equal(spareOf(weekly(50, { resetsInMs: 10 * 60_000 })), 40);
  assert.equal(spareOf(weekly(50, { resetsInMs: -60_000 })), 40);
  assert.equal(spareOf(weekly(50, { resetsInMs: HOUR_MS })), 40);
  assert.equal(spareOf(weekly(50, { resetsInMs: 2 * HOUR_MS })), 20);
});

test("with the same usage and reset, the member with the lower keep goes first", () => {
  const [low, high] = [member("zed", 1, 40, { keep: 5 }), member("amy", 1, 40, { keep: 30 })];
  assert.ok(spareOf(low.weekly) > spareOf(high.weekly));
  assert.deepEqual(numbers(dealt([run(1), run(2)], low, [high], NONE, NOW).starts), [1]);
  assert.deepEqual(dealt([run(1), run(2)], high, [low], NONE, NOW).left, [toOther(1, "zed")]);
});

test("equal spares go by login, case-insensitively", () => {
  const [upper, lower] = [member("Bob", 1, 40), member("alice", 1, 40)];
  assert.deepEqual(numbers(dealt([run(1)], lower, [upper], NONE, NOW).starts), [1]);
  assert.deepEqual(dealt([run(1)], upper, [lower], NONE, NOW), {
    starts: [],
    left: [toOther(1, "alice")],
    passed: new Map([[1, NOW]]),
  });
});

test("a full member is skipped whatever its spare", () => {
  const full = member("aaa", 0, 0, { resetsInMs: 0 });
  const deal = dealt([run(1), run(2)], member("me", 2, 80), [full], NONE, NOW);
  assert.deepEqual(numbers(deal.starts), [1, 2]);
  assert.deepEqual(deal.left, []);
});

test("a member with a missing or old reading gets no seat and holds nobody back", () => {
  const shared = Array.from({ length: 21 }, (_, i) => run(i + 1));
  const fresh = [10, 20, 30, 40, 50, 60].map((used, i) => member(`m${i}`, 3, used));
  const dealsBeside = (seventh: Member): readonly ReturnType<typeof dealt>[] =>
    fresh.map((self) =>
      dealt(shared, self, [seventh, ...fresh.filter((m) => m !== self)], NONE, NOW),
    );
  const startsOf = (deals: readonly ReturnType<typeof dealt>[]): readonly number[] =>
    deals.flatMap((deal) => numbers(deal.starts)).toSorted((a, b) => a - b);
  const leftToSeventh = (deals: readonly ReturnType<typeof dealt>[]): readonly number[] =>
    deals.flatMap((deal) => deal.left.filter((l) => l.to === "seventh").map((l) => l.issue));
  const unread: readonly Member[] = [
    member("seventh", 3, 0, { agoMs: READING_FRESH_MS + 1 }),
    { login: "seventh", free: 3, weekly: null, missingSkills: [] },
  ];
  for (const seventh of unread) {
    const deals = dealsBeside(seventh);
    assert.deepEqual(startsOf(deals), numbers(shared.slice(0, 18)));
    assert.deepEqual(leftToSeventh(deals), []);
  }
  const seated = dealsBeside(member("seventh", 3, 0, { agoMs: READING_FRESH_MS }));
  assert.deepEqual(startsOf(seated), numbers(shared.slice(3)));
  assert.deepEqual(
    leftToSeventh(seated),
    fresh.flatMap(() => [1, 2, 3]),
  );
});

test("with every other reading old the drive takes as many issues as it has slots", () => {
  const old = { agoMs: READING_FRESH_MS + 1 };
  const others = [member("a", 3, 0, old), member("b", 3, 0, old)];
  const deal = dealt([1, 2, 3, 4, 5].map(run), member("me", 3, 80), others, NONE, NOW);
  assert.deepEqual(numbers(deal.starts), [1, 2, 3]);
  assert.deepEqual(deal.left, []);
  assert.deepEqual(deal.passed, new Map());
});

test("two drives that see different readings can be dealt the same issue", () => {
  const shared = [run(1), run(2)];
  const alice = member("alice", 1, 60);
  const bob = member("bob", 1, 20);
  const bobSeenOld = member("bob", 1, 20, { agoMs: READING_FRESH_MS + 1 });
  assert.deepEqual(numbers(dealt(shared, alice, [bobSeenOld], NONE, NOW).starts), [1]);
  assert.deepEqual(numbers(dealt(shared, bob, [alice], NONE, NOW).starts), [1]);
});

test("an issue passed over for 15 minutes starts whatever the order says", () => {
  const self = member("me", 1, 80);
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
  const ordered = dealt(shared, self, [member("more", 3, 10)], passed, NOW);
  assert.deepEqual(numbers(ordered.starts), [2]);
  assert.deepEqual(ordered.left, [toOther(1, "more"), toOther(3, "more")]);
  assert.deepEqual(ordered.passed, kept);
  const mine = dealt(
    [run(1), run(2)],
    member("me", 1, 10),
    [member("less", 1, 85)],
    new Map([[2, ago(PASSED_LIMIT_MS)]]),
    NOW,
  );
  assert.deepEqual(numbers(mine.starts), [2]);
  assert.deepEqual(mine.left, []);
  assert.deepEqual(mine.passed, new Map());
  const full = dealt(shared, member("me", 0, 80), [member("more", 3, 10)], passed, NOW);
  assert.deepEqual(full.starts, []);
});

test("with no other candidate every issue that fits starts", () => {
  const deal = dealt([run(1), run(2)], member("me", 2, 60), [], NONE, NOW);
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
      member(`${r() < 0.5 ? "M" : "m"}${i}`, 1 + Math.floor(r() * 3), Math.floor(r() * 6) * 10, {
        resetsInMs: Math.floor(r() * 8) * 24 * HOUR_MS - HOUR_MS,
        keep: Math.floor(r() * 3) * 10,
        agoMs: Math.floor(r() * READING_FRESH_MS),
      }),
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

test("a reading is needed only with a free slot while deps runs, and not while held", () => {
  const old = weekly(40, { agoMs: READING_FRESH_MS + 1 });
  assert.equal(needsReading(1, "going", null, null, NOW), true);
  assert.equal(needsReading(1, "going", old, null, NOW), true);
  assert.equal(needsReading(1, "going", weekly(40, { agoMs: READING_FRESH_MS }), null, NOW), false);
  assert.equal(needsReading(0, "going", null, null, NOW), false);
  assert.equal(needsReading(1, "pick", null, null, NOW), false);
  assert.equal(needsReading(1, "start", null, null, NOW), false);
  assert.equal(needsReading(1, "going", null, "2026-12-17T13:00:00+00:00", NOW), false);
});

test("a member that lacks the skill gets no seat for the issue", () => {
  const docs = { ...run(1), skill: "acme:docs" };
  const rich = { ...member("rich", 1, 10), missingSkills: ["acme:docs"] };
  const [poor, last] = [member("poor", 1, 50), member("last", 1, 80)];
  const shared = [docs, run(2), run(3)];
  const poors = dealt(shared, poor, [rich, last], NONE, NOW);
  assert.deepEqual(numbers(poors.starts), [1]);
  assert.deepEqual(poors.left, [toOther(2, "rich"), toOther(3, "last")]);
  assert.deepEqual(numbers(dealt(shared, rich, [poor, last], NONE, NOW).starts), [2]);
  assert.deepEqual(numbers(dealt(shared, last, [rich, poor], NONE, NOW).starts), [3]);
  const nobodyElse = dealt([docs, run(2)], poor, [rich], NONE, NOW);
  assert.deepEqual(numbers(nobodyElse.starts), [1]);
});
