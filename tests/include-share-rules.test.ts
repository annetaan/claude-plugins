import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type ClosedPull,
  lineChanges,
  type ListedPull,
  localState,
  newestShared,
  type ShareFacts,
  shareBody,
  type SharedPull,
  shareState,
} from "../plugins/annetaan/skills/workflow/scripts/pure/include-share.ts";

const url = (n: number): string => `https://github.com/o/r/pull/${n}`;

const open = (number: number, blob: string | null): SharedPull =>
  Object.freeze({ number, url: url(number), blob });

const closed = (number: number, blob: string | null, merged: boolean): ClosedPull =>
  Object.freeze({ number, url: url(number), blob, merged });

const facts = (over: Partial<ShareFacts>): ShareFacts =>
  Object.freeze({ ignored: false, main: "m", base: "b", open: null, closed: null, ...over });

const stateOf = (over: Partial<ShareFacts>): ReturnType<typeof shareState> => {
  const given = facts(over);
  const before = JSON.stringify(given);
  const state = shareState(given);
  assert.equal(JSON.stringify(given), before);
  return state;
};

test("shareState is absent without the file, even when git ignores it", () => {
  assert.deepEqual(stateOf({ main: null, ignored: true, open: open(1, "x") }), {
    state: "absent",
    pr: null,
  });
});

test("shareState is ignored when git ignores the untracked file", () => {
  assert.deepEqual(stateOf({ ignored: true, base: null }), { state: "ignored", pr: null });
});

test("shareState is same when the blob equals the default branch's", () => {
  assert.deepEqual(stateOf({ base: "m", open: open(4, "x") }), { state: "same", pr: null });
});

test("shareState is proposed when the open pull request holds the same blob", () => {
  assert.deepEqual(stateOf({ open: open(4, "m"), closed: closed(2, "m", false) }), {
    state: "proposed",
    pr: { number: 4, url: url(4) },
  });
});

test("shareState differs with the open pull request when its blob is another", () => {
  assert.deepEqual(stateOf({ open: open(4, "x"), closed: closed(2, "m", false) }), {
    state: "differs",
    open: { number: 4, url: url(4) },
  });
});

test("shareState is declined when the newest closed one was closed unmerged with the same blob", () => {
  assert.deepEqual(stateOf({ closed: closed(2, "m", false) }), {
    state: "declined",
    pr: { number: 2, url: url(2) },
  });
});

test("shareState differs after a merged one with the same blob", () => {
  assert.deepEqual(stateOf({ closed: closed(2, "m", true) }), { state: "differs", open: null });
});

test("shareState differs after one closed unmerged with other content", () => {
  assert.deepEqual(stateOf({ closed: closed(2, "x", false) }), { state: "differs", open: null });
  assert.deepEqual(stateOf({ closed: closed(2, null, false) }), { state: "differs", open: null });
});

test("localState returns null when the blobs differ, so gh is read next", () => {
  assert.equal(localState(Object.freeze({ ignored: false, main: "m", base: "b" })), null);
  assert.equal(localState(Object.freeze({ ignored: false, main: "m", base: null })), null);
  assert.deepEqual(localState(Object.freeze({ ignored: false, main: "m", base: "m" })), {
    state: "same",
    pr: null,
  });
});

test("lineChanges keeps each file's order, drops empty lines and duplicates", () => {
  assert.deepEqual(lineChanges("/b\n\n/a\n/c\n/a\n", "/c\n/z\n\n/y\n/z\n"), {
    added: ["/b", "/a"],
    removed: ["/z", "/y"],
  });
  assert.deepEqual(lineChanges("/a\n", ""), { added: ["/a"], removed: [] });
  assert.deepEqual(lineChanges("/a", "/a\n"), { added: [], removed: [] });
});

test("shareBody is one diff block with + lines then - lines", () => {
  const changes = Object.freeze({
    added: Object.freeze(["/b", "!/c"]),
    removed: Object.freeze(["/z"]),
  });
  assert.equal(shareBody(changes), "```diff\n+/b\n+!/c\n-/z\n```\n");
  assert.equal(shareBody({ added: [], removed: [] }), "```diff\n```\n");
});

const listed = (number: number, headRefName: string): ListedPull =>
  Object.freeze({ number, url: url(number), state: "OPEN", headRefName, headRefOid: "0" });

test("newestShared takes the highest worktreeinclude/* and ignores other prefixes", () => {
  const prs = Object.freeze([
    listed(3, "worktreeinclude/a"),
    listed(9, "worktreeincludex/a"),
    listed(5, "worktreeinclude/b"),
    listed(7, "level/c"),
  ]);
  assert.equal(newestShared(prs)?.number, 5);
  assert.equal(newestShared([listed(9, "worktreeincludex/a")]), null);
  assert.equal(newestShared([]), null);
});
