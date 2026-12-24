import { test } from "node:test";
import assert from "node:assert/strict";
import type { DashboardComment } from "../plugins/drive-issues/scripts/pure/dashboards.ts";
import {
  attempted,
  DEPS_LOCK_TTL_MS,
  DEPS_TRIES,
  depsLockOf,
  type DepsReport,
  lastRunOf,
  renderDepsDashboard,
  renderDepsLock,
  triesOf,
  withStale,
} from "../plugins/drive-issues/scripts/pure/deps-dashboard.ts";
import type { PluginVersion } from "../plugins/drive-issues/scripts/pure/version.ts";

const VERSION: PluginVersion = { version: "0.162.0", released: true };

const NOW = Date.parse("2026-12-18T12:00:00Z");

const comment = (id: number, login: string, body: string, agoMs: number): DashboardComment => ({
  id,
  login,
  body,
  createdAtMs: NOW - agoMs,
  updatedAtMs: NOW - agoMs,
});

const lock = (id: number, login: string, agoMs: number): DashboardComment =>
  comment(id, login, renderDepsLock(login, new Date(NOW - agoMs).toISOString(), VERSION), agoMs);

test("depsLockOf picks the lowest live comment and lists the expired ones, whatever the login", () => {
  const comments = [
    lock(1, "old", DEPS_LOCK_TTL_MS + 1),
    comment(2, "me", "**[ex-drive]** Machine: me", 0),
    lock(3, "me", 60_000),
    lock(4, "other", 30_000),
    lock(5, "me", 10_000),
  ];
  assert.deepEqual(depsLockOf(comments, NOW), {
    holder: { commentId: 3, login: "me", updatedAtMs: NOW - 60_000, version: VERSION },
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

test("renderDepsLock renders the prefix, the login, the update time and the plugin version on one line", () => {
  assert.equal(
    renderDepsLock("me", "2026-12-18T12:00:00.000Z", VERSION),
    "**[ex-deps]** Lock: me (updated 2026-12-18T12:00:00.000Z, plugin 0.162.0)",
  );
});

test("depsLockOf reads the plugin version of the holder, and null from a lock without one or with a malformed one", () => {
  const workingTree: PluginVersion = { version: "0.162.0", released: false };
  const at = "2026-12-18T12:00:00.000Z";
  const cases: readonly (readonly [string, PluginVersion | null])[] = [
    [renderDepsLock("me", at, VERSION), VERSION],
    [renderDepsLock("me", at, workingTree), workingTree],
    [`${renderDepsLock("me", at, VERSION)}\r\nmore (text)`, VERSION],
    [`**[ex-deps]** Lock: me (updated ${at})`, null],
    [`**[ex-deps]** Lock: me (updated ${at}, plugin v0.162)`, null],
    [`**[ex-deps]** Lock: me (updated ${at}, plugin )`, null],
    ["**[ex-deps]** Lock: me", null],
  ];
  for (const [body, version] of cases) {
    assert.deepEqual(
      depsLockOf([comment(1, "me", body, 0)], NOW).holder,
      { commentId: 1, login: "me", updatedAtMs: NOW, version },
      body,
    );
  }
});

const EMPTY: DepsReport = {
  login: "me",
  at: "2026-12-18T12:00:00.000Z",
  sha: "abc",
  version: VERSION,
  needs: [],
  waitsOnYou: [],
  conflicts: [],
  stale: [],
};

const FP = "a".repeat(64);

const headingsOf = (body: string): readonly string[] =>
  body.split("\n").flatMap((line) => (line.startsWith("## ") ? [line.slice(3)] : []));

test("renderDepsDashboard renders each list in order and None. for an empty one", () => {
  const before = renderDepsDashboard(null);
  assert.match(before, /No deps run has finished yet\./u);
  assert.deepEqual(headingsOf(before), ["Stale"]);
  const empty = renderDepsDashboard(EMPTY);
  assert.match(empty, /^Last run: me, 2026-12-18T12:00:00.000Z, at abc, plugin 0\.162\.0$/mu);
  assert.deepEqual(headingsOf(empty), ["Needs", "Waiting on you", "Likely to conflict", "Stale"]);
  assert.equal(empty.match(/^None\.$/gmu)?.length, 4);
  const full = renderDepsDashboard({
    ...EMPTY,
    needs: [{ blocked: 2, by: 1, why: "#2 uses #1" }],
    conflicts: [{ a: 5, b: 6, files: ["a.ts", "b.ts"] }],
    waitsOnYou: [{ number: 7, holds: [8, 9] }],
    stale: [{ number: 10, fingerprint: FP, tries: 0, problem: null }],
  });
  for (const line of [
    "## Needs\n\n- #2 waits on #1: #2 uses #1\n",
    "## Waiting on you\n\n- #7 waits on #8, #9\n",
    "## Likely to conflict\n\n- #5 and #6 both change a.ts, b.ts\n",
    `- #10: tried 0 times (\`${FP}\`)\n`,
  ]) {
    assert.ok(full.includes(line), line);
  }
});

test("lastRunOf reads the plugin version of the last run, null without a readable one, and nothing before a run finished", () => {
  const body = renderDepsDashboard(EMPTY);
  assert.deepEqual(lastRunOf(body), { version: VERSION });
  assert.deepEqual(lastRunOf(body.replaceAll("\n", "\r\n")), { version: VERSION });
  assert.deepEqual(lastRunOf(withStale(body, [])), { version: VERSION });
  const workingTree = { version: "0.162.0", released: false };
  assert.deepEqual(lastRunOf(renderDepsDashboard({ ...EMPTY, version: workingTree })), {
    version: workingTree,
  });
  for (const written of ["", ", plugin 0.162", ", plugin 0.162.0 and more", ", plugin "]) {
    const older = body.replace(", plugin 0.162.0", written);
    assert.notEqual(older, body);
    assert.deepEqual(lastRunOf(older), { version: null }, written);
  }
  assert.equal(lastRunOf(renderDepsDashboard(null)), null);
  assert.equal(lastRunOf(""), null);
});

const counted = [0, 1, 2, 3].map((tries) => ({ number: 10 + tries, fingerprint: FP, tries }));

const three = counted.map((issue) => ({ ...issue, problem: null }));

test("triesOf reads back what withStale wrote, also from a body with CRLF, and skips a line it cannot read", () => {
  for (const body of ["", "A report.\n", renderDepsDashboard(EMPTY)]) {
    const written = withStale(body, three);
    assert.deepEqual([...triesOf(written).values()], counted);
    assert.deepEqual([...triesOf(written.replaceAll("\n", "\r\n")).values()], counted);
    assert.equal(withStale(written, three), written);
    assert.deepEqual(triesOf(withStale(written, [])), new Map());
  }
  const broken = withStale("", three).replace("tried 1 time", "tried once");
  assert.deepEqual([...triesOf(broken).keys()], [10, 12, 13]);
  assert.deepEqual(triesOf("no section"), new Map());
});

test("withStale keeps the report part and replaces only what follows the last Stale heading", () => {
  const why = `uses it\n## Stale\n- #3: tried 1 time (\`${FP}\`)`;
  const body = renderDepsDashboard({ ...EMPTY, needs: [{ blocked: 2, by: 1, why }] });
  assert.deepEqual(triesOf(body), new Map());
  const next = withStale(body, three);
  assert.ok(next.startsWith(body.slice(0, body.lastIndexOf("## Stale"))));
});

test("attempted starts a new number or a new text at 1, adds 1 to a known one and drops the others", () => {
  const before = new Map(counted.map((s) => [s.number, s] as const));
  const other = "b".repeat(64);
  assert.deepEqual(
    attempted(
      [
        { number: 11, fingerprint: FP },
        { number: 12, fingerprint: other },
        { number: 20, fingerprint: FP },
      ],
      before,
    ),
    [
      { number: 11, fingerprint: FP, tries: 2, problem: null },
      { number: 12, fingerprint: other, tries: 1, problem: null },
      { number: 20, fingerprint: FP, tries: 1, problem: null },
    ],
  );
});

test("a stale issue waits on you from DEPS_TRIES tries on", () => {
  assert.equal(DEPS_TRIES, 2);
  const lines = withStale("", three)
    .split("\n")
    .filter((line) => line.startsWith("- #"));
  assert.deepEqual(lines, [
    `- #10: tried 0 times (\`${FP}\`)`,
    `- #11: tried 1 time (\`${FP}\`)`,
    `- #12: tried 2 times (\`${FP}\`), waits on you`,
    `- #13: tried 3 times (\`${FP}\`), waits on you`,
  ]);
});

test("200 issues that all conflict render within 60,000 characters, with whole lines, the count of the rest and the Stale section whole", () => {
  const numbers = Array.from({ length: 200 }, (_, i) => i + 1);
  const conflicts = numbers.flatMap((a) =>
    numbers.slice(a).map((b) => ({ a, b, files: ["plugins/annetaan/README.md"] })),
  );
  const stale = numbers.map((number) => ({ number, fingerprint: FP, tries: 2 }));
  const body = renderDepsDashboard({
    ...EMPTY,
    conflicts,
    stale: stale.map((issue) => ({ ...issue, problem: null })),
  });
  assert.ok(body.length <= 60_000 && body.length > 59_800, String(body.length));
  assert.deepEqual([...triesOf(body).values()], stale);
  const shown = body.match(/^- #\d+ and #\d+ both change plugins\/annetaan\/README\.md$/gmu) ?? [];
  assert.ok(shown.length > 0);
  assert.ok(body.includes(`\n- and ${conflicts.length - shown.length} more pairs\n\n## Stale\n`));
});

test("withStale cuts more pairs of a body already cut so that a grown Stale section fits, and counts every pair left out", () => {
  const numbers = Array.from({ length: 200 }, (_, i) => i + 1);
  const conflicts = numbers.flatMap((a) =>
    numbers.slice(a).map((b) => ({ a, b, files: ["plugins/annetaan/README.md"] })),
  );
  const stale = numbers.map((number) => ({ number, fingerprint: FP, tries: 1 }));
  const before = renderDepsDashboard({ ...EMPTY, conflicts });
  for (const body of [before, before.replaceAll("\n", "\r\n")]) {
    const grown = withStale(
      body,
      stale.map((issue) => ({ ...issue, problem: null })),
    );
    assert.ok(grown.length <= 60_000, String(grown.length));
    assert.deepEqual([...triesOf(grown).values()], stale);
    const shown =
      grown.match(/^- #\d+ and #\d+ both change plugins\/annetaan\/README\.md$/gmu) ?? [];
    assert.ok(shown.length > 0);
    assert.deepEqual(grown.match(/^- and \d+ more pairs$/gmu), [
      `- and ${conflicts.length - shown.length} more pairs`,
    ]);
    assert.equal(
      withStale(
        grown,
        stale.map((issue) => ({ ...issue, problem: null })),
      ),
      grown,
    );
  }
});

test("a stale issue's problem shows under its line on one line, cut to 120 characters, and changes no count", () => {
  const problem = `the judge\nfailed: ${"x".repeat(200)}`;
  const body = withStale("", [
    { number: 1, fingerprint: FP, tries: 1, problem },
    { number: 2, fingerprint: FP, tries: 2, problem: null },
    { number: 3, fingerprint: FP, tries: 2, problem: "- #4: tried 1 time (`x`)\n## Stale" },
  ]);
  assert.ok(
    body.endsWith(
      [
        `- #1: tried 1 time (\`${FP}\`)`,
        `  - Last try: the judge failed: ${"x".repeat(120 - "the judge failed: ".length)}`,
        `- #2: tried 2 times (\`${FP}\`), waits on you`,
        `- #3: tried 2 times (\`${FP}\`), waits on you`,
        "  - Last try: - #4: tried 1 time (`x`) ## Stale\n",
      ].join("\n"),
    ),
    body,
  );
  const without = withStale("", [
    { number: 1, fingerprint: FP, tries: 1, problem: null },
    { number: 2, fingerprint: FP, tries: 2, problem: null },
    { number: 3, fingerprint: FP, tries: 2, problem: null },
  ]);
  assert.deepEqual(triesOf(body), triesOf(without));
  assert.equal(triesOf(body).size, 3);
});

test("200 stale issues with problems render within 60,000 characters", () => {
  const numbers = Array.from({ length: 200 }, (_, i) => i + 1);
  const conflicts = numbers.slice(1).map((b) => ({ a: 1, b, files: ["x".repeat(200)] }));
  const stale = numbers.map((number) => ({
    number,
    fingerprint: FP,
    tries: 2,
    problem: "p".repeat(500),
  }));
  const body = renderDepsDashboard({ ...EMPTY, conflicts, stale });
  assert.ok(body.length <= 60_000, String(body.length));
  assert.equal(triesOf(body).size, 200);
});

test("a Stale section too long for every problem keeps each issue and its count, shows the first problems and counts the others", () => {
  const numbers = Array.from({ length: 400 }, (_, i) => i + 1);
  const counts = numbers.map((number) => ({ number, fingerprint: FP, tries: 2 }));
  const conflicts = numbers.slice(1).map((b) => ({ a: 1, b, files: ["a.ts"] }));
  const stale = counts.map((issue) => ({ ...issue, problem: "p".repeat(120) }));
  const body = renderDepsDashboard({ ...EMPTY, conflicts, stale });
  assert.ok(body.length <= 60_000, String(body.length));
  assert.deepEqual([...triesOf(body).values()], counts);
  const shown = body.match(/^ {2}- Last try: p{120}$/gmu)?.length ?? 0;
  assert.ok(shown > 0 && shown < 400, String(shown));
  assert.ok(body.endsWith(`\n\nThe last problem of ${400 - shown} more issues is left out.\n`));
  const bare = counts.map((issue) => ({ ...issue, problem: null }));
  assert.ok(!withStale(body, bare).includes("left out"));
});
