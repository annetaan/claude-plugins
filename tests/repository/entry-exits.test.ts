import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const root = join(import.meta.dirname, "../..");

const git = (cwd: string, ...args: readonly string[]): string => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

const scripts = git(root, "ls-files", "--", "plugins")
  .split("\n")
  .filter((path) => path.endsWith(".sh"));
const entries = scripts.filter(
  (path) => !/^plugins\/[^/]+\/scripts\/ts\.sh$/u.test(path) && basename(path) !== "comments.sh",
);
const checks = scripts.filter((path) => basename(path) === "comments.sh");

const outside = mkdtempSync(join(tmpdir(), "entry-exits-"));
after(() => {
  rmSync(outside, { recursive: true, force: true });
});

const ran = (path: string, args: readonly string[]) => {
  const result = spawnSync(join(root, path), args, {
    cwd: outside,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

const assertOutsideClone = (): void => {
  const status = spawnSync("git", ["rev-parse", "--git-dir"], {
    cwd: outside,
    stdio: "ignore",
  }).status;
  assert.notEqual(status, 0, `${outside} is inside a git repository, so no entry runs there`);
};

test("every entry exits 1 with text on stderr and nothing on stdout when run with no arguments", () => {
  assertOutsideClone();
  assert.ok(entries.length > 0, "no entry found under plugins");
  for (const path of entries) {
    const result = ran(path, []);
    assert.equal(result.status, 1, `${path}: exit code, stderr: ${result.stderr}`);
    assert.equal(result.stdout, "", `${path}: stdout`);
    assert.notEqual(result.stderr.trim(), "", `${path}: stderr is blank`);
  }
});

test("comments.sh exits 2 with text on stderr on an unknown flag", () => {
  assertOutsideClone();
  const [path, ...others] = checks;
  assert.ok(
    path !== undefined && others.length === 0,
    `want one comments.sh, got: ${checks.join(", ")}`,
  );
  const result = ran(path, ["--no-such-flag"]);
  assert.equal(result.status, 2, `${path}: exit code, stderr: ${result.stderr}`);
  assert.equal(result.stdout, "", `${path}: stdout`);
  assert.notEqual(result.stderr.trim(), "", `${path}: stderr is blank`);
});

test("--help and -h of every entry of annetaan exit 0 with the usage on stdout and nothing on stderr", () => {
  assertOutsideClone();
  const annetaan = [...entries, ...checks].filter((path) => path.startsWith("plugins/annetaan/"));
  assert.equal(annetaan.length, 13, annetaan.join(", "));
  const wrong = annetaan.flatMap((path) =>
    ["--help", "-h"].flatMap((flag) => {
      const result = ran(path, [flag]);
      return result.status === 0 &&
        result.stderr === "" &&
        result.stdout.startsWith(`usage: ${basename(path)} `)
        ? []
        : [`${path} ${flag}: exit ${result.status}`];
    }),
  );
  assert.deepEqual(wrong, []);
});
