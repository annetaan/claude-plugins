import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import {
  ROLES,
  formatTable,
  measureRoles,
  wordCount,
  type RoleReport,
  type RoleSpec,
} from "./role-words-model.ts";

const SCRIPT = join(import.meta.dirname, "role-words.sh");
const S = "plugins/annetaan/skills";
const SH = "plugins/annetaan/shared";

const tmp = mkdtempSync(join(tmpdir(), "role-words-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const declaring = (name: string, body: readonly string[]): string =>
  [
    "# Skill",
    "",
    `**\`$${name}\` below means \`\${CLAUDE_SKILL_DIR}\`**, the absolute path of this skill's directory.`,
    "",
    ...body,
  ].join("\n");

const TREE: ReadonlyMap<string, string> = new Map([
  [
    `${S}/one/SKILL.md`,
    declaring("ONE", [
      "## Steps",
      "",
      "Read `$ONE/loop.md`, then [the finish](finish.md#end), then <plugin>/shared/rules.md.",
      "Roles read `roles/worker.md` and prompts come from `prompts/worker.md`.",
      "Another skill: `two/guide.md`.",
      "",
      "```",
      "`$ONE/fenced.md`",
      "```",
    ]),
  ],
  [`${S}/one/loop.md`, "Loop words here. See `nested.md` and `shared/rules.md`."],
  [`${S}/one/nested.md`, "nested one two three four"],
  [`${S}/one/finish.md`, "finish"],
  [`${S}/one/fenced.md`, "never read"],
  [
    `${S}/one/roles/worker.md`,
    "Read `shared/rules.md`, `shared/other.md` and `$ONE/review-files.md`.",
  ],
  [`${S}/one/roles/design.md`, "Read `DESIGN.md` from the target, and `worker.md`."],
  [`${S}/one/review-files.md`, "Read `loop.md`."],
  [`${S}/one/prompts/worker.md`, "prompt template words"],
  [`${S}/two/SKILL.md`, "# Two"],
  [`${S}/two/guide.md`, "guide"],
  [`${SH}/rules.md`, "Rules point at `shared/other.md`."],
  [`${SH}/other.md`, "other shared file"],
]);

const SPECS: readonly RoleSpec[] = [
  { name: "main", entry: `${S}/one/SKILL.md`, kind: "main" },
  { name: "worker", entry: `${S}/one/roles/worker.md`, kind: "role" },
  { name: "designer", entry: `${S}/one/roles/design.md`, kind: "role" },
];

const pathsOf = (report: RoleReport | undefined): readonly string[] =>
  (report?.files ?? []).map(({ path }) => path).toSorted();

test("wordCount counts whitespace-separated tokens as wc -w does", () => {
  assert.equal(wordCount(""), 0);
  assert.equal(wordCount("  \n\t "), 0);
  assert.equal(wordCount("one"), 1);
  assert.equal(wordCount(" one  two\nthree\tfour `five` "), 5);
});

test("the main role walks its own skill files and stops at roles, prompts and shared", () => {
  const [main] = measureRoles(TREE, SPECS);
  assert.deepEqual(pathsOf(main), [
    `${SH}/rules.md`,
    `${S}/one/SKILL.md`,
    `${S}/one/finish.md`,
    `${S}/one/loop.md`,
    `${S}/one/nested.md`,
  ]);
});

test("a role reads only what its entry names, in its skill and in shared", () => {
  const [, worker] = measureRoles(TREE, SPECS);
  assert.deepEqual(pathsOf(worker), [
    `${SH}/other.md`,
    `${SH}/rules.md`,
    `${S}/one/review-files.md`,
    `${S}/one/roles/worker.md`,
  ]);
});

test("a role does not take a name differing only in case", () => {
  const [, , designer] = measureRoles(TREE, SPECS);
  assert.deepEqual(pathsOf(designer), [`${S}/one/roles/design.md`, `${S}/one/roles/worker.md`]);
});

test("a role's files sort by words, then by path, and add up to its total", () => {
  const [main] = measureRoles(TREE, SPECS);
  assert.ok(main !== undefined);
  const words = main.files.map(({ words: w }) => w);
  assert.deepEqual(
    words,
    words.toSorted((a, b) => b - a),
  );
  assert.equal(
    main.totalWords,
    words.reduce((a, b) => a + b, 0),
  );
  const tied = measureRoles(
    new Map([
      [`${S}/x/SKILL.md`, "# X"],
      [`${S}/x/roles/r.md`, "Read `b.md` and `a.md`."],
      [`${S}/x/roles/a.md`, "w"],
      [`${S}/x/roles/b.md`, "w"],
    ]),
    [{ name: "r", entry: `${S}/x/roles/r.md`, kind: "role" }],
  );
  assert.deepEqual(
    tied[0]?.files.map(({ path }) => path),
    [`${S}/x/roles/r.md`, `${S}/x/roles/a.md`, `${S}/x/roles/b.md`],
  );
});

test("a missing entry throws", () => {
  assert.throws(
    () => measureRoles(TREE, [{ name: "gone", entry: `${S}/one/roles/gone.md`, kind: "role" }]),
    /roles\/gone\.md does not exist/,
  );
});

test("formatTable lists each role and the files by words with their readers", () => {
  const table = formatTable(measureRoles(TREE, SPECS));
  assert.match(
    table,
    /^main: \d+ words in 5 files \(plugins\/annetaan\/skills\/one\/SKILL\.md\)$/m,
  );
  assert.match(table, /^worker: \d+ words in 4 files/m);
  assert.match(table, /^Files by words, with the roles that read each:$/m);
  assert.match(table, /plugins\/annetaan\/shared\/rules\.md \(main, worker\)$/m);
  const summary = table.slice(table.indexOf("Files by words"));
  const counts = [...summary.matchAll(/^\s+(\d+) {2}/gm)].map((m) => Number(m[1]));
  assert.deepEqual(
    counts,
    counts.toSorted((a, b) => b - a),
  );
});

const run = (...args: readonly string[]): SpawnSyncReturns<string> =>
  spawnSync("bash", [SCRIPT, ...args], { encoding: "utf8" });

const fixture = join(tmp, "tree");
for (const [path, text] of TREE) {
  mkdirSync(join(fixture, path, ".."), { recursive: true });
  writeFileSync(join(fixture, path), text);
}

test("the script measures the seven roles of the repository", () => {
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  for (const { name } of ROLES) {
    assert.match(result.stdout, new RegExp(`^${name}: \\d+ words in \\d+ files`, "m"));
  }
  assert.doesNotMatch(result.stdout, /DESIGN\.md/);
});

test("--json prints every role with its files", () => {
  const result = run("--json");
  assert.equal(result.status, 0, result.stderr);
  const { roles } = JSON.parse(result.stdout) as { readonly roles: readonly RoleReport[] };
  assert.deepEqual(
    roles.map(({ role }) => role),
    ROLES.map(({ name }) => name),
  );
  for (const report of roles) {
    assert.deepEqual(Object.keys(report), ["role", "entry", "totalWords", "files"]);
    assert.ok(report.files.length > 0);
  }
});

const full = join(tmp, "full");
const FULL: ReadonlyMap<string, string> = new Map([
  ...ROLES.map(({ entry }): readonly [string, string] => [entry, "Read `shared/judgement.md`."]),
  [`${SH}/judgement.md`, "one two three"],
]);
for (const [path, text] of FULL) {
  mkdirSync(join(full, path, ".."), { recursive: true });
  writeFileSync(join(full, path), text);
}

test("the script measures the roles under the root it is given", () => {
  const result = run(full);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^design: 5 words in 2 files/m);
  assert.match(
    result.stdout,
    /^ {2}3 {2}plugins\/annetaan\/shared\/judgement\.md \(workflow main, design, implementation, seat, pj planner, issue writer, project reviewer\)$/m,
  );
  const json = run("--json", full);
  assert.equal(json.status, 0, json.stderr);
  const { roles } = JSON.parse(json.stdout) as { readonly roles: readonly RoleReport[] };
  assert.ok(roles.every(({ totalWords }) => totalWords === 5));
});

test("a root without the seven roles fails on the first missing entry", () => {
  const result = run(fixture);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(
    result.stderr,
    /^error: plugins\/annetaan\/skills\/workflow\/SKILL\.md does not exist\n$/,
  );
});

test("a root without plugins/annetaan fails", () => {
  const result = run(join(tmp, "nothing"));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^error: /);
});

test("an unknown argument prints the usage", () => {
  for (const args of [["--unknown"], ["--json", "--json"], ["a", "b"]]) {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "usage: bash tests/role-words.sh [--json] [<root>]\n");
  }
});
