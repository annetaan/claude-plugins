import { test } from "node:test";
import assert from "node:assert/strict";
import {
  currentSignatures,
  expandMissing,
  formatImpossibleEntry,
  IMPOSSIBLE_FILE,
  IMPOSSIBLE_REASONS,
  impossibleFlags,
  modelSignature,
  olderModelEntries,
  parseImpossibleFile,
  upsertImpossibleEntry,
  type ImpossibleEntry,
} from "../plugins/annetaan/scripts/pure/impossible.ts";

const STANDARD_AGY = "design=agy, worker=opus/medium, review=opus/high";
const HIGH_CLAUDE = "design=fable/medium, worker=opus/high, review=opus/high+fable/medium";

const entry = (overrides: Partial<ImpossibleEntry> = {}): ImpossibleEntry =>
  Object.freeze({
    date: "2026-12-03",
    request: "#390 Keep an IMPOSSIBLE.md",
    level: "standard",
    source: "file",
    runner: "agy",
    model: STANDARD_AGY,
    reason: "round-cap",
    check: "task-1 round 5 left open R5.1 the cache keeps a stale value",
    missing: "a check was missing",
    report: "work-reports/2026-12-03-1202-4d67fa4",
    ...overrides,
  });

const SECTION = `## 2026-12-03 · #390 Keep an IMPOSSIBLE.md

- Level: standard (file)
- Runner: agy
- Model: ${STANDARD_AGY}
- Reason: round-cap
- Check: task-1 round 5 left open R5.1 the cache keeps a stale value
- Missing: a check was missing
- Report: work-reports/2026-12-03-1202-4d67fa4
`;

test("the file name is IMPOSSIBLE.md and the reasons are the closed set", () => {
  assert.equal(IMPOSSIBLE_FILE, "IMPOSSIBLE.md");
  assert.deepEqual(IMPOSSIBLE_REASONS, [
    "round-cap",
    "design-failed",
    "plan-broke",
    "decision",
    "blocking",
    "detail",
    "merge-failed",
    "finish-failed",
    "user-stop",
    "agy-failed",
  ]);
});

test("modelSignature names the design runner, the worker and the seats in seat order", () => {
  assert.equal(modelSignature("standard", "agy"), STANDARD_AGY);
  assert.equal(
    modelSignature("standard", "claude"),
    "design=opus/medium, worker=opus/medium, review=opus/high",
  );
  assert.equal(
    modelSignature("high", "agy"),
    "design=agy, worker=opus/high, review=opus/high+fable/medium",
  );
  assert.equal(modelSignature("high", "claude"), HIGH_CLAUDE);
  assert.equal(
    modelSignature("standard", "none"),
    "design=none, worker=opus/medium, review=opus/high",
  );
});

test("modelSignature throws on a level the table does not have", () => {
  assert.throws(() => modelSignature("2", "agy"), /no such level: 2/);
});

test("currentSignatures holds every level under agy and claude", () => {
  assert.deepEqual(currentSignatures(), {
    standard: {
      agy: STANDARD_AGY,
      claude: "design=opus/medium, worker=opus/medium, review=opus/high",
    },
    high: {
      agy: "design=agy, worker=opus/high, review=opus/high+fable/medium",
      claude: HIGH_CLAUDE,
    },
  });
});

test("expandMissing gives the sentence of each short word, keeps other text squeezed, and - for none", () => {
  assert.equal(expandMissing(null), "-");
  assert.equal(expandMissing(" \n "), "-");
  assert.equal(expandMissing("vague"), "the goal was vague");
  assert.equal(expandMissing(" check "), "a check was missing");
  assert.equal(expandMissing("model"), "the model could not do it");
  assert.equal(expandMissing("the  API\nwas down"), "the API was down");
});

test("impossibleFlags reads --reason and the optional texts", () => {
  assert.deepEqual(impossibleFlags(Object.freeze(["--reason", "user-stop"])), {
    reason: "user-stop",
    request: null,
    check: null,
    missing: null,
  });
  assert.deepEqual(
    impossibleFlags(
      Object.freeze([
        "--missing",
        "vague",
        "--reason",
        "agy-failed",
        "--check",
        "agy exited 2",
        "--request",
        "add a cache",
      ]),
    ),
    { reason: "agy-failed", request: "add a cache", check: "agy exited 2", missing: "vague" },
  );
});

test("impossibleFlags returns a message for a bad flag, a repeat, a missing value or reason", () => {
  assert.equal(
    impossibleFlags(["--reason", "user-stop", "--why", "x"]),
    "impossible: --why is not a flag",
  );
  assert.equal(
    impossibleFlags(["--reason", "user-stop", "--reason", "decision"]),
    "impossible: --reason given twice",
  );
  assert.equal(impossibleFlags(["--reason"]), "impossible: --reason needs a value");
  const reasons = `impossible needs --reason ${IMPOSSIBLE_REASONS.join(", ")}`;
  assert.equal(impossibleFlags(["--reason", "tired"]), reasons);
  assert.equal(impossibleFlags(["--check", "x"]), reasons);
  assert.equal(impossibleFlags([]), reasons);
});

test("formatImpossibleEntry writes one section with every field on one line", () => {
  assert.equal(formatImpossibleEntry(entry()), SECTION);
  const squeezed = formatImpossibleEntry(
    entry({ request: "two\nlines", check: "a\n\nb", missing: "x\ty" }),
  );
  assert.match(squeezed, /^## 2026-12-03 · two lines\n/u);
  assert.match(squeezed, /\n- Check: a b\n- Missing: x y\n/u);
});

test("parseImpossibleFile reads back what formatImpossibleEntry writes", () => {
  const second = entry({
    date: "2026-12-04",
    request: "(no request)",
    level: "high",
    source: "override",
    runner: "claude",
    model: HIGH_CLAUDE,
    reason: "decision",
    check: "-",
    missing: "-",
    report: "work-reports/2026-12-04-0900-bbbbbbb",
  });
  const text = `# Impossible\n\nintro\n\n${formatImpossibleEntry(entry())}\n${formatImpossibleEntry(second)}`;
  assert.deepEqual(parseImpossibleFile(text), [entry(), second]);
});

test("parseImpossibleFile tolerates hand-written prose, CRLF and other headings, and skips broken sections", () => {
  const text = [
    "# Impossible",
    "",
    "## Notes",
    "",
    "- Report: nothing here",
    "",
    "## 2026-12-03 · #390 Keep an IMPOSSIBLE.md\r",
    "",
    "A note I wrote by hand.\r",
    "- Level: standard (file)\r",
    "- Runner: agy",
    "- Owner: me",
    `- Model: ${STANDARD_AGY}`,
    "- Reason: round-cap",
    "- Check: task-1 round 5 left open R5.1 the cache keeps a stale value",
    "- Missing: a check was missing",
    "- Report: work-reports/2026-12-03-1202-4d67fa4",
    "",
    "## 2026-12-05 · broken",
    "",
    "- Level: standard (file)",
    "- Runner: robot",
    "",
  ].join("\n");
  assert.deepEqual(parseImpossibleFile(text), [entry()]);
  assert.deepEqual(parseImpossibleFile(""), []);
});

test("upsertImpossibleEntry starts a missing file with the header", () => {
  const { text, action } = upsertImpossibleEntry("", entry());
  assert.equal(action, "appended");
  assert.match(text, /^# Impossible\n\n\S.*\n\n## 2026-12-03 · /u);
  assert.ok(text.endsWith(SECTION));
  assert.deepEqual(parseImpossibleFile(text), [entry()]);
});

test("upsertImpossibleEntry appends a new report and leaves everything before it byte for byte", () => {
  const first = upsertImpossibleEntry("", entry()).text;
  const handEdited = `${first}\nMy own note after the entry, no newline at the end`;
  const other = entry({ report: "work-reports/2026-12-04-0900-bbbbbbb", reason: "user-stop" });
  const { text, action } = upsertImpossibleEntry(handEdited, other);
  assert.equal(action, "appended");
  assert.ok(text.startsWith(`${handEdited}\n`));
  assert.ok(text.endsWith(formatImpossibleEntry(other)));
  assert.deepEqual(parseImpossibleFile(text), [entry(), other]);
});

test("upsertImpossibleEntry replaces only the section with the same report", () => {
  const other = entry({ report: "work-reports/2026-12-04-0900-bbbbbbb", reason: "user-stop" });
  const third = entry({ report: "work-reports/2026-12-05-0900-ccccccc", reason: "decision" });
  const header = "# Impossible\r\n\r\nKept as I wrote it.\r\n\r\n";
  const before = `${header}${formatImpossibleEntry(other)}\n${formatImpossibleEntry(entry())}\nprose I added under it\n\n${formatImpossibleEntry(third)}`;
  const again = entry({ missing: "the goal was vague", check: "R6.1 still open" });
  const { text, action } = upsertImpossibleEntry(before, again);
  assert.equal(action, "updated");
  assert.equal(
    text,
    `${header}${formatImpossibleEntry(other)}\n${formatImpossibleEntry(again)}\n${formatImpossibleEntry(third)}`,
  );
  assert.deepEqual(parseImpossibleFile(text), [other, again, third]);
  const last = upsertImpossibleEntry(text, entry({ ...third, check: "changed" }));
  assert.equal(last.action, "updated");
  assert.ok(last.text.endsWith(formatImpossibleEntry(entry({ ...third, check: "changed" }))));
  assert.ok(last.text.startsWith(`${header}${formatImpossibleEntry(other)}\n`));
});

test("upsertImpossibleEntry leaves its frozen inputs as they were", () => {
  const given = entry();
  const copy = { ...given };
  upsertImpossibleEntry(SECTION, given);
  assert.deepEqual(given, copy);
  assert.ok(Object.isFrozen(given));
});

test("olderModelEntries keeps the entries whose Model: differs from the level and runner given", () => {
  const entries = Object.freeze([
    entry(),
    entry({ runner: "claude", model: HIGH_CLAUDE, report: "work-reports/b" }),
    entry({ runner: "none", model: modelSignature("standard", "none"), report: "work-reports/c" }),
    entry({ model: "design=agy, worker=sonnet/low, review=sonnet/low", report: "work-reports/d" }),
  ]);
  assert.deepEqual(
    olderModelEntries(entries, "standard", "agy").map((one) => one.report),
    ["work-reports/b", "work-reports/c", "work-reports/d"],
  );
  assert.deepEqual(
    olderModelEntries(entries, "high", "claude").map((one) => one.report),
    ["work-reports/2026-12-03-1202-4d67fa4", "work-reports/c", "work-reports/d"],
  );
  assert.equal(entries.length, 4);
});
