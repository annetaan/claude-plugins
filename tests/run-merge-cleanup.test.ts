import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ON_PR,
  branchListed,
  clone,
  git,
  merge,
  runName,
  runWorktree,
  setup,
} from "./run-merge-fixtures.ts";

test("merge removes the worktree that has the head branch checked out", () => {
  setup(ON_PR, "[]", "pass");
  const out = merge();
  assert.equal(out.status, "merged", JSON.stringify(out));
  assert.deepEqual(out.worktree, { name: runName, moved: [] });
  assert.deepEqual(out.branch, { name: "feat/2", local: "deleted", remote: "deleted" });
  assert.deepEqual(out.errors, []);
  assert.ok(!existsSync(runWorktree), runWorktree);
  assert.ok(!branchListed("feat/2"));
});

test("merge removes a finish stop's worktree whose detached HEAD is the head branch's tip", () => {
  setup(ON_PR, "[]", "pass");
  git(runWorktree, "update-ref", "--no-deref", "HEAD", "HEAD");
  const out = merge();
  assert.equal(out.status, "merged", JSON.stringify(out));
  assert.deepEqual(out.worktree, { name: runName, moved: [] });
  assert.deepEqual(out.branch, { name: "feat/2", local: "deleted", remote: "deleted" });
  assert.deepEqual(out.errors, []);
  assert.ok(!existsSync(runWorktree), runWorktree);
});

test("merge skips a finish stop's worktree whose directory is gone, and deletes the head branch", () => {
  setup(ON_PR, "[]", "pass");
  git(runWorktree, "update-ref", "--no-deref", "HEAD", "HEAD");
  rmSync(runWorktree, { recursive: true, force: true });
  const out = merge();
  assert.equal(out.status, "merged", JSON.stringify(out));
  assert.equal(out.worktree, null);
  assert.deepEqual(out.branch, { name: "feat/2", local: "deleted", remote: "deleted" });
  assert.deepEqual(out.errors, []);
});

test("merge names a failed search for the worktree in errors and still deletes the head branch", () => {
  setup(ON_PR, "[]", "pass");
  git(runWorktree, "update-ref", "--no-deref", "HEAD", "HEAD");
  writeFileSync(join(clone, ".git/worktrees", runName, "HEAD"), "garbage\n");
  const out = merge();
  assert.equal(out.status, "merged", JSON.stringify(out));
  assert.equal(out.worktree, null);
  assert.deepEqual(out.branch, { name: "feat/2", local: "deleted", remote: "deleted" });
  assert.deepEqual(
    (out.errors ?? []).map((e) => e.step),
    ["worktree"],
  );
});

test("merge leaves a worktree that holds uncommitted work, keeps its local branch and names it in errors", () => {
  setup(ON_PR, "[]", "pass");
  writeFileSync(join(runWorktree, "a"), "unsaved\n");
  const out = merge();
  assert.equal(out.status, "merged", JSON.stringify(out));
  assert.equal(out.worktree, null);
  assert.deepEqual(out.branch, { name: "feat/2", local: "kept", remote: "deleted" });
  assert.deepEqual(out.errors, [
    { step: "worktree", message: `${realpathSync(runWorktree)} holds uncommitted, so it stays` },
  ]);
  assert.equal(readFileSync(join(runWorktree, "a"), "utf8"), "unsaved\n");
  assert.ok(branchListed("feat/2"));
});
