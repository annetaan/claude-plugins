import { test } from "node:test";
import assert from "node:assert/strict";
import type { PluginVersion } from "../../plugins/drive-issues/scripts/pure/version.ts";
import {
  changedFrom,
  depsStartsIn,
  labelsOf,
  memoryOf,
  type Memory,
  type MemoryChange,
} from "../../plugins/drive-issues/skills/drive/scripts/pure/memory.ts";

const HELD = {
  reason: "usage",
  keep: 10,
  until: "2026-12-25T12:00:00+09:00",
  readAt: "2026-12-25T02:00:00.000Z",
  fiveHour: null,
  sevenDay: { usedPercent: 91, resetsAt: "2026-12-26T00:00:00Z" },
} as const;

const FAILING = {
  since: "2026-12-25T01:00:00.000Z",
  last: "2026-12-25T01:02:00.000Z",
  error: 'gh: "x"',
};

const FULL = {
  role: "drive",
  clone: "/work/repo",
  runs: 3,
  keep: 25,
  plugin: "/cache/0.9.0",
  stop: "asked",
  held: HELD,
  shown: "abc123",
  failing: FAILING,
  unstarted: new Map([[5, "claim failed"]]),
  depsStarts: {
    version: "0.9.0",
    starts: new Map([[7, { number: 7, fingerprint: "f7", tries: 2 }]]),
  },
  moves: {
    seen: "0.10.0",
    update: { to: "0.10.0", why: "offline", atMs: 1 },
    come: [{ to: "0.11.0", why: "broken", atMs: 2 }],
  },
} as const satisfies MemoryChange;

const TEXTS: Readonly<Record<string, string>> = {
  "drive-issues.role": "drive",
  "drive-issues.clone": "/work/repo",
  "drive-issues.runs": "3",
  "drive-issues.keep": "25",
  "drive-issues.plugin": "/cache/0.9.0",
  "drive-issues.stop": "asked",
  "drive-issues.held":
    '{"reason":"usage","keep":10,"until":"2026-12-25T12:00:00+09:00","readAt":"2026-12-25T02:00:00.000Z","fiveHour":null,"sevenDay":{"usedPercent":91,"resetsAt":"2026-12-26T00:00:00Z"}}',
  "drive-issues.shown": "abc123",
  "drive-issues.failing":
    '{"since":"2026-12-25T01:00:00.000Z","last":"2026-12-25T01:02:00.000Z","error":"gh: \\"x\\""}',
  "drive-issues.unstarted": '{"5":"claim failed"}',
  "drive-issues.deps-starts": '{"version":"0.9.0","texts":{"7":{"fingerprint":"f7","starts":2}}}',
  "drive-issues.moves":
    '{"seen":"0.10.0","update":{"to":"0.10.0","why":"offline","atMs":1},"come":[{"to":"0.11.0","why":"broken","atMs":2}]}',
};

const EMPTY: Omit<Memory, "labels"> = {
  role: null,
  clone: null,
  runs: 2,
  keep: 10,
  plugin: null,
  stop: null,
  held: null,
  shown: null,
  failing: null,
  unstarted: new Map(),
  depsStarts: { version: null, starts: new Map() },
  moves: { seen: null, update: null, come: [] },
};

test("labelsOf writes the text of all 12 labels, in the order of the change", () => {
  assert.deepEqual(
    labelsOf(FULL),
    Object.entries(TEXTS).map(([label, text]) => `${label}=${text}`),
  );
  assert.deepEqual(labelsOf({ stop: "stopped", role: null }), [
    "drive-issues.stop=stopped",
    "drive-issues.role=",
  ]);
  assert.deepEqual(labelsOf({}), []);
});

test("labelsOf removes a label with the empty text", () => {
  assert.deepEqual(
    labelsOf({
      role: null,
      stop: null,
      held: null,
      shown: null,
      failing: null,
      unstarted: EMPTY.unstarted,
      moves: EMPTY.moves,
    }),
    [
      "drive-issues.role=",
      "drive-issues.stop=",
      "drive-issues.held=",
      "drive-issues.shown=",
      "drive-issues.failing=",
      "drive-issues.unstarted=",
      "drive-issues.moves=",
    ],
  );
});

test("memoryOf reads all 12 labels back", () => {
  assert.deepEqual(memoryOf({ labels: TEXTS }), { ...FULL, labels: TEXTS });
});

test("memoryOf reads a hold whose usage could not be read", () => {
  const { keep, until, readAt } = HELD;
  const held = { reason: "unread", keep, until, readAt } as const;
  const text = JSON.stringify(held);
  assert.deepEqual(labelsOf({ held }), [`drive-issues.held=${text}`]);
  assert.deepEqual(memoryOf({ labels: { "drive-issues.held": text } }).held, held);
});

test("memoryOf gives every field its empty value for a missing label", () => {
  assert.deepEqual(memoryOf({}), { ...EMPTY, labels: {} });
  assert.deepEqual(memoryOf({ labels: {} }), { ...EMPTY, labels: {} });
});

test("memoryOf gives a field its empty value for a malformed label", () => {
  const malformed: Readonly<Record<string, readonly string[]>> = {
    "drive-issues.role": ["", "other"],
    "drive-issues.runs": ["", "0", "x", "1.5"],
    "drive-issues.keep": ["", "101", "x"],
    "drive-issues.stop": ["", "x"],
    "drive-issues.held": [
      "",
      "{",
      "null",
      "[]",
      JSON.stringify({ ...HELD, until: "soon" }),
      JSON.stringify({ ...HELD, sevenDay: null }),
      JSON.stringify({ ...HELD, fiveHour: 5 }),
    ],
    "drive-issues.failing": ["", "x", "null", "{}", JSON.stringify({ ...FAILING, last: "soon" })],
    "drive-issues.unstarted": ["", "x", "null", "5", '{"x":"e","7":1}'],
    "drive-issues.deps-starts": ["", "{", "null", "[]", '{"version":1,"texts":{"5":null,"x":{}}}'],
    "drive-issues.moves": ["", "x", "null", "[]", '{"seen":"v1","update":1,"come":2}'],
  };
  for (const [label, texts] of Object.entries(malformed)) {
    for (const text of texts) {
      const labels = { [label]: text };
      assert.deepEqual(memoryOf({ labels }), { ...EMPTY, labels }, `${label}=${text}`);
    }
  }
});

test("changedFrom keeps what differs from the label as read", () => {
  const memory = memoryOf({ labels: TEXTS });
  assert.deepEqual(changedFrom(memory, FULL), {});
  assert.deepEqual(changedFrom(memory, { ...FULL, runs: 4, failing: null }), {
    runs: 4,
    failing: null,
  });
});

test("changedFrom reads a missing label as the empty text", () => {
  const memory = memoryOf({});
  assert.deepEqual(
    changedFrom(memory, { held: null, unstarted: EMPTY.unstarted, moves: EMPTY.moves }),
    {},
  );
  assert.deepEqual(changedFrom(memory, { held: HELD }), { held: HELD });
});

test("changedFrom removes a malformed label, though its field reads as empty", () => {
  const memory = memoryOf({
    labels: { "drive-issues.held": "{", "drive-issues.failing": "x", "drive-issues.moves": "[]" },
  });
  const change = { held: null, failing: null, moves: EMPTY.moves };
  assert.deepEqual(changedFrom(memory, change), change);
});

test("depsStartsIn counts the starts of the own version alone", () => {
  const own: PluginVersion = { version: "0.9.0", released: true };
  assert.deepEqual(depsStartsIn(FULL.depsStarts, own), FULL.depsStarts.starts);
  assert.deepEqual(depsStartsIn(FULL.depsStarts, { ...own, version: "0.8.0" }), new Map());
  assert.deepEqual(depsStartsIn(FULL.depsStarts, { ...own, released: false }), new Map());
  assert.deepEqual(depsStartsIn(EMPTY.depsStarts, own), new Map());
});
