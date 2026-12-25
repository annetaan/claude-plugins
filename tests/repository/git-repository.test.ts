import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitEnvironment, gitWith, temporaryDirectory } from "../helpers/git-repository.ts";

const tmp = temporaryDirectory("git-repository");
const home = join(tmp, "made/home");
const env = gitEnvironment(home);
const { git, gitResult } = gitWith(env);
const repository = join(tmp, "repository");
git(tmp, "init", "-q", "-b", "main", repository);

test("gitEnvironment makes a missing home and keeps the rest of the environment", () => {
  assert.ok(existsSync(home));
  assert.equal(env["HOME"], home);
  assert.equal(env["PATH"], process.env["PATH"]);
});

test("git commits as t and returns what git printed", () => {
  writeFileSync(join(repository, "a.txt"), "a\n");
  git(repository, "add", "a.txt");
  git(repository, "commit", "-q", "-m", "a");
  assert.equal(
    git(repository, "log", "--format=%an <%ae> %cn <%ce> %s"),
    "t <t@example.com> t <t@example.com> a\n",
  );
});

test("git throws with what git wrote to stderr when it fails", () => {
  assert.throws(() => git(repository, "rev-parse", "--verify", "gone"), {
    name: "AssertionError",
    message: /fatal: Needed a single revision/u,
  });
});

test("gitResult gives the status and asserts nothing", () => {
  assert.equal(gitResult(repository, "rev-parse", "-q", "--verify", "gone").status, 1);
  assert.equal(gitResult(repository, "rev-parse", "-q", "--verify", "HEAD").status, 0);
});
