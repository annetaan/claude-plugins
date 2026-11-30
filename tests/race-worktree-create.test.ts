import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  captured,
  type Created,
  git,
  lines,
  main,
  runAsync,
  tip,
} from "./worktree-create-fixtures.ts";

let created: readonly Created[] = [];

test("6 parallel creates against a moved origin all print ready on origin's tip", async () => {
  const runs = await Promise.all(Array.from({ length: 6 }, runAsync));
  created = runs.map((run, i) => {
    assert.equal(run.code, 0, `create ${i + 1} exited non-zero: ${run.stderr} ${run.stdout}`);
    const d = JSON.parse(run.stdout) as Created;
    assert.equal(d.status, "ready", `create ${i + 1} status: ${run.stdout}`);
    assert.equal(d.head, tip, `create ${i + 1} head is not origin's tip: ${run.stdout}`);
    return d;
  });
});

test("6 parallel creates add work-reports/ to the exclude file once", () => {
  assert.equal(created.length, 6);
  const exclude = lines(readFileSync(join(main, ".git/info/exclude"), "utf8"));
  assert.equal(exclude.filter((line) => line === "work-reports/").length, 1);
  assert.equal(exclude.filter((line) => line === ".claude/worktrees/").length, 1);
  const adders = created.filter((d) => d.ignored.includes("work-reports/"));
  assert.equal(adders.length, 1, JSON.stringify(created.map((d) => d.ignored)));
  assert.deepEqual(adders[0]?.ignored, [".claude/worktrees/", "work-reports/"]);
});

test("the names are distinct", () => {
  assert.equal(new Set(created.map((d) => d.name)).size, 6);
  for (const d of created) {
    assert.match(d.name, /^run-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?$/);
  }
});

test("every worktree is listed, owns its git dir and is clean, and MAIN is clean", () => {
  assert.equal(created.length, 6);
  const listed = lines(git(main, "worktree", "list", "--porcelain"));
  for (const d of created) {
    assert.ok(listed.includes(`worktree ${d.worktree}`), `git worktree list misses ${d.worktree}`);
    const gitdir = captured(readFileSync(join(d.worktree, ".git"), "utf8")).slice(
      "gitdir: ".length,
    );
    assert.equal(basename(gitdir), d.name, `${d.name} has the git dir ${gitdir}`);
    assert.equal(
      git(d.worktree, "status", "--porcelain"),
      "",
      `status of ${d.worktree} is not empty`,
    );
  }
  assert.equal(git(main, "status", "--porcelain"), "", "status of MAIN is not empty");
});
