import { test } from "node:test";
import assert from "node:assert/strict";
import type { DashboardComment } from "../plugins/annetaan/scripts/pure/dashboards.ts";
import {
  DEPS_LOCK_TTL_MS,
  depsLockOf,
  renderDepsDashboard,
  renderDepsLock,
} from "../plugins/annetaan/scripts/pure/deps-dashboard.ts";

const NOW = Date.parse("2026-12-18T12:00:00Z");

const comment = (id: number, login: string, body: string, agoMs: number): DashboardComment => ({
  id,
  login,
  body,
  createdAtMs: NOW - agoMs,
  updatedAtMs: NOW - agoMs,
});

const lock = (id: number, login: string, agoMs: number): DashboardComment =>
  comment(id, login, renderDepsLock(login, new Date(NOW - agoMs).toISOString()), agoMs);

test("depsLockOf picks the lowest live comment and lists the expired ones, whatever the login", () => {
  const comments = [
    lock(1, "old", DEPS_LOCK_TTL_MS + 1),
    comment(2, "me", "**[ex-drive]** Machine: me", 0),
    lock(3, "me", 60_000),
    lock(4, "other", 30_000),
    lock(5, "me", 10_000),
  ];
  assert.deepEqual(depsLockOf(comments, NOW), {
    holder: { commentId: 3, login: "me", updatedAtMs: NOW - 60_000 },
    expiredIds: [1],
  });
  assert.deepEqual(depsLockOf([lock(7, "me", 1), lock(6, "me", 2)], NOW).holder?.commentId, 6);
  assert.deepEqual(depsLockOf([], NOW), { holder: null, expiredIds: [] });
});

test("depsLockOf counts a lock live until 10 minutes after its last update and expired from then on", () => {
  assert.equal(DEPS_LOCK_TTL_MS, 10 * 60_000);
  const live = depsLockOf([lock(1, "a", 9 * 60_000 + 59_000)], NOW);
  assert.deepEqual([live.holder?.commentId, live.expiredIds], [1, []]);
  const lapsed = depsLockOf([lock(1, "a", 10 * 60_000)], NOW);
  assert.deepEqual([lapsed.holder, lapsed.expiredIds], [null, [1]]);
});

test("renderDepsLock renders the prefix, the login and the update time on one line", () => {
  assert.equal(
    renderDepsLock("me", "2026-12-18T12:00:00.000Z"),
    "**[ex-deps]** Lock: me (updated 2026-12-18T12:00:00.000Z)",
  );
});

test("renderDepsDashboard renders each list and None. for an empty one", () => {
  assert.match(renderDepsDashboard(null), /No ex-deps run has finished yet\./u);
  const empty = renderDepsDashboard({
    login: "me",
    at: "2026-12-18T12:00:00.000Z",
    sha: "abc",
    added: [],
    removed: [],
    held: [],
    unordered: [],
    waitsOnYou: [],
    stale: [],
  });
  assert.match(empty, /^Last run: me, 2026-12-18T12:00:00.000Z, at abc$/mu);
  for (const heading of [
    "Added",
    "Removed",
    "Held",
    "Unordered",
    "Waiting on you",
    "Still stale",
  ]) {
    assert.ok(empty.includes(`## ${heading}\n\nNone.\n`), heading);
  }
  const full = renderDepsDashboard({
    login: "me",
    at: "2026-12-18T12:00:00.000Z",
    sha: "abc",
    added: [{ blocked: 2, by: 1, why: "#2 uses #1" }],
    removed: [{ blocked: 3, by: 1, why: "no longer" }],
    held: [{ blocked: 4, by: 1, why: "#4 uses #1", action: "add" }],
    unordered: [{ a: 5, b: 6, files: ["a.ts", "b.ts"] }],
    waitsOnYou: [{ number: 7, holds: [8, 9] }],
    stale: [10],
  });
  for (const line of [
    "## Added\n\n- #2 waits on #1: #2 uses #1\n",
    "## Removed\n\n- #3 waits on #1: no longer\n",
    "## Held\n\n- add: #4 waits on #1: #4 uses #1\n",
    "## Unordered\n\n- #5 and #6 share a.ts, b.ts\n",
    "## Waiting on you\n\n- #7 waits on #8, #9\n",
    "## Still stale\n\n- #10\n",
  ]) {
    assert.ok(full.includes(line), line);
  }
});
