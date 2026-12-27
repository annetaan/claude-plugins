import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isWorktreeName,
  worktreeKind,
  worktreePrefix,
} from "../../plugins/annetaan/scripts/pure/worktree-kind.ts";

test("worktreeKind reads run-* and propose-* and nothing else", () => {
  assert.equal(worktreeKind("run-2026-01-01-0000"), "run");
  assert.equal(worktreeKind("propose-x-2"), "propose");
  for (const name of ["seat-run-x-a", "task-1", "run-", "run-a/b"]) {
    assert.equal(worktreeKind(name), null, name);
  }
});

test("isWorktreeName takes a name of its own kind alone", () => {
  assert.equal(isWorktreeName("run-a", "run"), true);
  assert.equal(isWorktreeName("propose-a", "propose"), true);
  assert.equal(isWorktreeName("propose-a", "run"), false);
  assert.equal(isWorktreeName("run-a", "propose"), false);
  assert.equal(isWorktreeName("run-", "run"), false);
});

test("worktreePrefix is the kind and a dash", () => {
  assert.equal(worktreePrefix("run"), "run-");
  assert.equal(worktreePrefix("propose"), "propose-");
});
