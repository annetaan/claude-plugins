import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { codesOf } from "./lint-codes.ts";

const script = join(import.meta.dirname, "../plugins/annetaan/scripts/planned-issue.sh");

const tmp = mkdtempSync(join(tmpdir(), "planned-issue-roadmap-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
const work = join(tmp, "work");
mkdirSync(home);

const env = {
  ...process.env,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

const git = (cwd: string, ...args: readonly string[]): void => {
  const result = spawnSync("git", args, { cwd, env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
};

git(tmp, "init", "-q", "-b", "main", "work");
git(tmp, "init", "-q", "--bare", "origin.git");
writeFileSync(join(work, "README.md"), "readme\n");
git(work, "add", "README.md");
git(work, "commit", "-q", "-m", "init");
git(work, "remote", "add", "origin", "../origin.git");
git(work, "push", "-q", "origin", "main");

const run = (args: readonly string[]) =>
  spawnSync("bash", [script, ...args], { cwd: work, env, encoding: "utf8" });

const json = (result: ReturnType<typeof run>) => {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const roadmap = (...args: readonly string[]) => json(run(["--roadmap", ...args]));
const codes = (...args: readonly string[]): string => codesOf(roadmap(...args).reasons).join(",");
const writeRoadmap = (text: string): void => {
  writeFileSync(join(work, "roadmap.md"), text);
};
test("no roadmap file reads as no-file", () => {
  assert.equal(codes(), "no-file");
  assert.equal(roadmap().ok, false);
});

test("two roadmap files read as several-files", () => {
  writeRoadmap("## A\n");
  mkdirSync(join(work, "doc"));
  writeFileSync(join(work, "doc/ROADMAP.md"), "## B\n");
  assert.equal(codes(), "several-files");
  const d = roadmap();
  assert.deepEqual(d.files, ["roadmap.md", "doc/ROADMAP.md"]);
  assert.equal(d.path, null);
  rmSync(join(work, "doc"), { recursive: true });
});

test("a roadmap in the format lists its entries with their extents", () => {
  writeRoadmap("# Roadmap\n\nSome words.\n\n## First\n\nbody\n\n## Second\nlast line\n");
  const d = roadmap();
  assert.equal(d.ok, true, codes());
  assert.equal(d.path, "roadmap.md");
  assert.deepEqual(
    d.entries.map((e: { heading: string; start: number; end: number }) => [
      e.heading,
      e.start,
      e.end,
    ]),
    [
      ["First", 5, 8],
      ["Second", 9, 10],
    ],
  );
});

test("a ## line inside a code fence is no entry", () => {
  writeRoadmap("## First\n\n```\n## not an entry\n```\n\ntext\n");
  const d = roadmap();
  assert.deepEqual(
    d.entries.map((e: { heading: string }) => e.heading),
    ["First"],
  );
  assert.equal(d.entries[0].end, 7);
});

test("a ### heading stays inside its entry", () => {
  writeRoadmap("## First\n\n### Sub\n\nmore\n\n## Second\n");
  const d = roadmap();
  assert.deepEqual(
    d.entries.map((e: { heading: string; end: number }) => [e.heading, e.end]),
    [
      ["First", 6],
      ["Second", 7],
    ],
  );
  assert.equal(d.ok, true);
});

test("a duplicate heading is reported", () => {
  writeRoadmap("## A\n\n## B\n\n##   A  \n");
  assert.equal(codes(), "duplicate-heading");
  const d = roadmap();
  assert.deepEqual([d.reasons[0].line, d.reasons[0].heading], [5, "A"]);
  writeRoadmap("## A\n\n##\n\n##   \nx\n");
  assert.equal(codes(), "empty-heading,empty-heading");
  assert.equal(roadmap().entries.length, 1);
});

test("a # heading after the first entry is reported", () => {
  writeRoadmap("## A\n\n# Late title\n");
  assert.equal(codes(), "title-after-entry");
  writeRoadmap("# T\n\n# U\n\n## A\n");
  assert.equal(codes(), "several-titles");
  assert.equal(roadmap().reasons[0].line, 3);
});

test("a setext heading is reported", () => {
  writeRoadmap("## A\n\nSetext\n------\n");
  assert.equal(codes(), "setext-heading");
  writeRoadmap("# T\n\nA preamble\n===\n\n## A\n");
  assert.equal(codes(), "setext-heading");
  writeRoadmap("---\ntitle: x\n---\n\n## A\n");
  assert.equal(codes(), "");
  writeRoadmap("---\n## X\n# c1\n# c2\n---\n\n## A\n");
  assert.equal(codes(), "");
  assert.deepEqual(
    roadmap().entries.map((e: { heading: string }) => e.heading),
    ["A"],
  );
  writeRoadmap("## A\n\n1. step\n---\n\n2) step\n---\n");
  assert.equal(codes(), "");
});

test("a roadmap with no entry is in the format", () => {
  writeRoadmap("# Roadmap\n\nNothing left.\n");
  const d = roadmap();
  assert.equal(d.ok, true, codes());
  assert.deepEqual(d.entries, []);
});

test("--roadmap at a ref reads that ref and not the working tree", () => {
  writeRoadmap("## Committed\n");
  git(work, "add", "roadmap.md");
  git(work, "commit", "-q", "-m", "roadmap");
  writeRoadmap("## One\n\n## One\n");
  assert.equal(codes(), "duplicate-heading");
  assert.equal(codes("HEAD"), "");
  assert.equal(roadmap("HEAD").entries[0].heading, "Committed");
  assert.equal(codes("HEAD~1"), "no-file");
  assert.notEqual(run(["--roadmap", "no-such-ref"]).status, 0);
});

test("--roadmap reads a leading byte order mark the same in the working tree and at a ref", () => {
  writeRoadmap(`${String.fromCharCode(0xfeff)}## A\n`);
  git(work, "add", "roadmap.md");
  git(work, "commit", "-q", "-m", "bom");
  const here = roadmap();
  const atHead = roadmap("HEAD");
  writeRoadmap("## Committed\n");
  git(work, "add", "roadmap.md");
  git(work, "commit", "-q", "-m", "roadmap");
  assert.deepEqual(here.entries, []);
  assert.deepEqual(here.entries, atHead.entries);
  assert.deepEqual(here.reasons, atHead.reasons);
});

test("--roadmap outside a work tree is refused", () => {
  const plain = join(tmp, "plain");
  mkdirSync(plain);
  const result = spawnSync("bash", [script, "--roadmap"], {
    cwd: plain,
    env: { ...env, GIT_CEILING_DIRECTORIES: tmp },
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
});
