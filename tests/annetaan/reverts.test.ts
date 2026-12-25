import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectPrSignals,
  diffTouchesSameLines,
  FIX_WINDOW_MS,
  isFixPr,
  isRevertOf,
  parseUnifiedZeroDiff,
  rangesOverlap,
  type FileDiffRanges,
  type PrSignalInput,
} from "../../plugins/annetaan/scripts/pure/reverts.ts";

const pr = (
  fields: Partial<PrSignalInput> & { number: number; mergedAt: string },
): PrSignalInput => ({
  title: `pr ${fields.number}`,
  body: "",
  mergeCommitOid: null,
  mergeCommitMessage: null,
  headRefName: `feat/${fields.number}`,
  labels: [],
  diff: null,
  ...fields,
});

const DIFF = [
  "diff --git a/src/a.ts b/src/a.ts",
  "index 1111111..2222222 100644",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -3 +3 @@ context",
  "-old",
  "+new",
  "@@ -10,0 +11,2 @@",
  "+added",
  "+++ b/not/a/header",
  "@@ -20,3 +21,0 @@",
  "-gone",
  "-gone",
  "-gone",
  "diff --git a/b.md b/b.md",
  "new file mode 100644",
  "--- /dev/null",
  "+++ b/b.md",
  "@@ -0,0 +1,4 @@",
  "+x",
  "diff --git a/old.txt b/old.txt",
  "deleted file mode 100644",
  "--- a/old.txt",
  "+++ /dev/null",
  "@@ -1,2 +0,0 @@",
  "-y",
  "-y",
  'diff --git "a/sp ace.txt" "b/sp ace.txt"',
  '--- "a/sp ace.txt"',
  '+++ "b/sp ace.txt"',
  "@@ -5,2 +5,2 @@",
  "",
].join("\n");

test("parseUnifiedZeroDiff reads modifications, additions, deletions, new, deleted and quoted files", () => {
  assert.deepEqual(parseUnifiedZeroDiff(DIFF), {
    "src/a.ts": {
      old: [
        [3, 3],
        [20, 22],
      ],
      new: [
        [3, 3],
        [11, 12],
      ],
    },
    "b.md": { old: [], new: [[1, 4]] },
    "old.txt": { old: [[1, 2]], new: [] },
    "sp ace.txt": { old: [[5, 6]], new: [[5, 6]] },
  });
  assert.deepEqual(parseUnifiedZeroDiff(""), {});
});

const bump = (from: string, to: string, extra: readonly string[] = []): string =>
  [
    "diff --git a/p/.claude-plugin/plugin.json b/p/.claude-plugin/plugin.json",
    "--- a/p/.claude-plugin/plugin.json",
    "+++ b/p/.claude-plugin/plugin.json",
    "@@ -3 +3 @@",
    `-  "version": "${from}",`,
    `+  "version": "${to}",`,
    ...extra,
    "diff --git a/p/b.md b/p/b.md",
    "--- a/p/b.md",
    "+++ b/p/b.md",
    "@@ -4 +4 @@",
    "-line 4",
    "+typo fixed",
    "",
  ].join("\n");

test("parseUnifiedZeroDiff leaves out a hunk that changes only a version field", () => {
  assert.deepEqual(parseUnifiedZeroDiff(bump("0.1.0", "0.2.0")), {
    "p/b.md": { old: [[4, 4]], new: [[4, 4]] },
  });
  assert.deepEqual(
    parseUnifiedZeroDiff(
      bump("0.1.0", "0.2.0", ["@@ -7 +7 @@", '-  "name": "a",', '+  "name": "b",']),
    ),
    {
      "p/.claude-plugin/plugin.json": { old: [[7, 7]], new: [[7, 7]] },
      "p/b.md": { old: [[4, 4]], new: [[4, 4]] },
    },
  );
});

test("detectPrSignals does not count a fix that shares only the version line", () => {
  const first = pr({
    number: 1,
    mergedAt: "2026-11-02T00:00:00Z",
    diff: parseUnifiedZeroDiff(
      [
        "diff --git a/p/.claude-plugin/plugin.json b/p/.claude-plugin/plugin.json",
        "--- a/p/.claude-plugin/plugin.json",
        "+++ b/p/.claude-plugin/plugin.json",
        "@@ -3 +3 @@",
        '-  "version": "0.1.0",',
        '+  "version": "0.2.0",',
        "diff --git a/p/a.md b/p/a.md",
        "--- a/p/a.md",
        "+++ b/p/a.md",
        "@@ -2 +2 @@",
        "-line 2",
        "+a feature",
      ].join("\n"),
    ),
  });
  const fix = pr({
    number: 2,
    mergedAt: "2026-11-03T00:00:00Z",
    title: "Fix a typo in b",
    diff: parseUnifiedZeroDiff(bump("0.2.0", "0.3.0")),
  });
  assert.equal(detectPrSignals([first, fix]).get(1)?.fixWithin14d, false);
});

test("rangesOverlap is true only when two ranges share a line", () => {
  assert.equal(rangesOverlap([[1, 5]], [[5, 9]]), true);
  assert.equal(rangesOverlap([[1, 4]], [[5, 9]]), false);
  assert.equal(
    rangesOverlap(
      [[3, 3]],
      [
        [1, 2],
        [3, 3],
      ],
    ),
    true,
  );
  assert.equal(rangesOverlap([], [[1, 1]]), false);
});

test("diffTouchesSameLines matches the earlier post-image against the later pre-image of the same file", () => {
  const earlier: FileDiffRanges = { "a.ts": { old: [], new: [[10, 20]] } };
  assert.equal(
    diffTouchesSameLines(earlier, { "a.ts": { old: [[15, 15]], new: [[15, 15]] } }),
    true,
  );
  assert.equal(
    diffTouchesSameLines(earlier, { "a.ts": { old: [[21, 30]], new: [[10, 20]] } }),
    false,
  );
  assert.equal(diffTouchesSameLines(earlier, { "b.ts": { old: [[15, 15]], new: [] } }), false);
});

const original = pr({
  number: 12,
  mergedAt: "2026-11-10T00:00:00Z",
  title: "Add the gadget",
  mergeCommitOid: "abcdef0123456789abcdef0123456789abcdef01",
});

test("isRevertOf reads Reverts #n and Reverts owner/repo#n in the body", () => {
  const at = "2026-11-11T00:00:00Z";
  assert.equal(isRevertOf(pr({ number: 13, mergedAt: at, body: "Reverts #12" }), original), true);
  assert.equal(
    isRevertOf(pr({ number: 13, mergedAt: at, body: "reverts o/r#12\n" }), original),
    true,
  );
  assert.equal(isRevertOf(pr({ number: 13, mergedAt: at, body: "Reverts #123" }), original), false);
  assert.equal(isRevertOf(pr({ number: 13, mergedAt: at, body: "Fixes #12" }), original), false);
});

test('isRevertOf reads Revert "title" and Revert title', () => {
  const at = "2026-11-11T00:00:00Z";
  assert.equal(
    isRevertOf(pr({ number: 13, mergedAt: at, title: 'Revert "Add the gadget"' }), original),
    true,
  );
  assert.equal(
    isRevertOf(pr({ number: 13, mergedAt: at, title: "revert add the gadget" }), original),
    true,
  );
  assert.equal(
    isRevertOf(pr({ number: 13, mergedAt: at, title: "Revert something else" }), original),
    false,
  );
  const untitled = pr({ number: 14, mergedAt: "2026-11-01T00:00:00Z", title: " " });
  assert.equal(isRevertOf(pr({ number: 15, mergedAt: at, title: "Revert " }), untitled), false);
});

test("isRevertOf reads This reverts commit <sha> in the merge commit message", () => {
  const at = "2026-11-11T00:00:00Z";
  const message = (sha: string): string => `Revert x\n\nThis reverts commit ${sha}.\n`;
  assert.equal(
    isRevertOf(pr({ number: 13, mergedAt: at, mergeCommitMessage: message("abcdef0") }), original),
    true,
  );
  assert.equal(
    isRevertOf(
      pr({ number: 13, mergedAt: at, mergeCommitMessage: message("ABCDEF0123456789") }),
      original,
    ),
    true,
  );
  assert.equal(
    isRevertOf(pr({ number: 13, mergedAt: at, mergeCommitMessage: message("abcdef1") }), original),
    false,
  );
  assert.equal(
    isRevertOf(pr({ number: 13, mergedAt: at, mergeCommitMessage: message("abcde") }), original),
    false,
  );
});

test("isRevertOf needs the revert merged after the original", () => {
  const before = pr({ number: 13, mergedAt: "2026-11-09T00:00:00Z", body: "Reverts #12" });
  assert.equal(isRevertOf(before, original), false);
  const same = pr({ number: 13, mergedAt: original.mergedAt, body: "Reverts #12" });
  assert.equal(isRevertOf(same, original), false);
});

test("isFixPr reads a bug or fix label, a fix branch and a title that starts with a fix word", () => {
  const at = "2026-11-11T00:00:00Z";
  assert.equal(isFixPr(pr({ number: 1, mergedAt: at, labels: ["Bug"] })), true);
  assert.equal(isFixPr(pr({ number: 1, mergedAt: at, labels: ["fix"] })), true);
  assert.equal(isFixPr(pr({ number: 1, mergedAt: at, labels: ["enhancement"] })), false);
  for (const branch of ["fix/x", "bugfix/x", "Hotfix/x"]) {
    assert.equal(isFixPr(pr({ number: 1, mergedAt: at, headRefName: branch })), true, branch);
  }
  assert.equal(isFixPr(pr({ number: 1, mergedAt: at, headRefName: "feat/fix" })), false);
  for (const title of [
    "Fix the parser",
    "Fixes a crash",
    "fixed it",
    "Fixing",
    "bug in x",
    "Bugfix",
    "hotfix",
    "fix: route every fetch from origin through one clone lock",
    "fix(level): read the since date",
  ]) {
    assert.equal(isFixPr(pr({ number: 1, mergedAt: at, title })), true, title);
  }
  for (const title of [
    "Add a prefix",
    "Debugger support",
    "Fixture data",
    "feat: move pj-3-running's fixed steps into scripts/run.sh",
    "Lint the parent body and the decisions that follow fixed rules",
    "feat: treat documents lightly and fix format-only check failures on the spot",
  ]) {
    assert.equal(isFixPr(pr({ number: 1, mergedAt: at, title })), false, title);
  }
});

const touched = (old: [number, number][], now: [number, number][]): FileDiffRanges => ({
  "w.txt": { old, new: now },
});

const shift = (base: string, ms: number): string => new Date(Date.parse(base) + ms).toISOString();

test("detectPrSignals finds a revert and does not count it as a fix as well", () => {
  const base = pr({
    number: 1,
    mergedAt: "2026-11-01T00:00:00Z",
    title: "Add w",
    diff: touched([], [[1, 5]]),
  });
  const revert = pr({
    number: 2,
    mergedAt: "2026-11-02T00:00:00Z",
    title: 'Revert "Add w"',
    headRefName: "fix/revert-w",
    diff: touched([[1, 5]], []),
  });
  const signals = detectPrSignals([revert, base]);
  assert.deepEqual(signals.get(1), {
    reverted: true,
    revertedBy: 2,
    fixWithin14d: false,
    fixedBy: null,
    laterFixes: [],
  });
  assert.deepEqual(signals.get(2), {
    reverted: false,
    revertedBy: null,
    fixWithin14d: false,
    fixedBy: null,
    laterFixes: [],
  });
});

test("detectPrSignals finds a fix pull request on the same lines within 14 days", () => {
  const at = "2026-11-01T00:00:00Z";
  const base = pr({ number: 1, mergedAt: at, diff: touched([], [[1, 5]]) });
  const fix = (n: number, ms: number, old: [number, number][], title = "Fix w"): PrSignalInput =>
    pr({ number: n, mergedAt: shift(at, ms), title, diff: touched(old, old) });
  const fixFor = (later: PrSignalInput) => detectPrSignals([base, later]).get(1);
  assert.deepEqual(fixFor(fix(2, 86_400_000, [[3, 3]])), {
    reverted: false,
    revertedBy: null,
    fixWithin14d: true,
    fixedBy: 2,
    laterFixes: [{ pr: 2, files: ["w.txt"] }],
  });
  assert.equal(fixFor(fix(2, FIX_WINDOW_MS, [[3, 3]]))?.fixWithin14d, true);
  assert.equal(fixFor(fix(2, FIX_WINDOW_MS + 1000, [[3, 3]]))?.fixWithin14d, false);
  assert.equal(fixFor(fix(2, 86_400_000, [[6, 9]]))?.fixWithin14d, false);
  assert.equal(fixFor(fix(2, 86_400_000, [[3, 3]], "Tidy w"))?.fixWithin14d, false);
  assert.equal(
    fixFor(pr({ number: 2, mergedAt: shift(at, 1000), title: "Fix w", diff: null }))?.fixWithin14d,
    false,
  );
});

test("detectPrSignals names the first revert and the first fix in merge order", () => {
  const base = pr({ number: 5, mergedAt: "2026-11-01T00:00:00Z", diff: touched([], [[1, 5]]) });
  const fixA = pr({
    number: 9,
    mergedAt: "2026-11-03T00:00:00Z",
    title: "Fix a",
    diff: touched([[2, 2]], [[2, 2]]),
  });
  const fixB = pr({
    number: 7,
    mergedAt: "2026-11-04T00:00:00Z",
    title: "Fix b",
    diff: touched([[2, 2]], [[2, 2]]),
  });
  const revertA = pr({ number: 8, mergedAt: "2026-11-05T00:00:00Z", body: "Reverts #5" });
  const revertB = pr({ number: 6, mergedAt: "2026-11-06T00:00:00Z", body: "Reverts #5" });
  const signals = detectPrSignals([revertB, fixB, base, revertA, fixA]);
  assert.deepEqual(signals.get(5), {
    reverted: true,
    revertedBy: 8,
    fixWithin14d: true,
    fixedBy: 9,
    laterFixes: [
      { pr: 9, files: ["w.txt"] },
      { pr: 7, files: ["w.txt"] },
    ],
  });
  assert.deepEqual(
    [...signals.keys()].toSorted((a, b) => a - b),
    [5, 6, 7, 8, 9],
  );
});

test("detectPrSignals lists every later fix within 14 days, whatever file it changed", () => {
  const at = "2026-11-01T00:00:00Z";
  const base = pr({ number: 1, mergedAt: at, title: "Add w", diff: touched([], [[1, 5]]) });
  const other = pr({
    number: 2,
    mergedAt: shift(at, 86_400_000),
    title: "Fix v",
    diff: { "v.txt": { old: [[1, 1]], new: [[1, 1]] } },
  });
  const revert = pr({
    number: 3,
    mergedAt: shift(at, 2 * 86_400_000),
    title: 'Revert "Add w"',
    headRefName: "fix/revert-w",
    diff: touched([[1, 5]], []),
  });
  const plain = pr({
    number: 4,
    mergedAt: shift(at, 3 * 86_400_000),
    title: "Tidy v",
    diff: { "v.txt": { old: [[2, 2]], new: [[2, 2]] } },
  });
  const late = pr({
    number: 5,
    mergedAt: shift(at, FIX_WINDOW_MS + 1000),
    title: "Fix v again",
    diff: { "v.txt": { old: [[3, 3]], new: [[3, 3]] } },
  });
  const signal = detectPrSignals([late, plain, revert, other, base]).get(1);
  assert.deepEqual(signal?.laterFixes, [{ pr: 2, files: ["v.txt"] }]);
  assert.equal(signal?.fixWithin14d, false);
});
