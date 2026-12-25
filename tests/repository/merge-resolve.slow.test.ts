import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { parseSettings, SETTINGS_PATH } from "../../plugins/annetaan/scripts/pure/settings-file.ts";

const ROOT = join(import.meta.dirname, "../..");
const MANIFEST = "plugins/annetaan/.claude-plugin/plugin.json";
const WORK = "plugins/annetaan/skills/workflow/roles/work.md";
const DRIVE_MANIFEST = "plugins/drive-issues/.claude-plugin/plugin.json";
const DRIVE_README = "plugins/drive-issues/README.md";

const tmp = mkdtempSync(join(tmpdir(), "merge-resolve-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const home = join(tmp, "home");
mkdirSync(home);
writeFileSync(join(home, ".gitconfig"), "[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n");
const env = {
  ...process.env,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

const ran = (cwd: string, command: string, ...args: readonly string[]) =>
  spawnSync(command, args, { cwd, env, encoding: "utf8" });

const git = (cwd: string, ...args: readonly string[]): string => {
  const result = ran(cwd, "git", ...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

const versionIn = (text: string): string =>
  (JSON.parse(text) as { readonly version: string }).version;

const setVersion = (cwd: string, version: string): void => {
  const path = join(cwd, MANIFEST);
  const text = readFileSync(path, "utf8");
  writeFileSync(path, text.replace(`"version": "${versionIn(text)}"`, `"version": "${version}"`));
};

const edit = (cwd: string, path: string, change: (text: string) => string): void => {
  writeFileSync(join(cwd, path), change(readFileSync(join(cwd, path), "utf8")));
};

const seed = join(tmp, "seed");
git(tmp, "init", "-q", "-b", "main", seed);
for (const path of ["plugins", "tools", SETTINGS_PATH]) {
  cpSync(join(ROOT, path), join(seed, path), { recursive: true });
}
writeFileSync(join(seed, "notes.txt"), "notes\n");
setVersion(seed, "0.97.0");
git(seed, "add", ".");
git(seed, "commit", "-q", "-m", "init");

const originOf = (name: string): string => {
  const path = join(tmp, `${name}.git`);
  git(tmp, "clone", "-q", "--bare", seed, path);
  return path;
};

const cloneOf = (origin: string, name: string): string => {
  const path = join(tmp, name);
  git(tmp, "clone", "-q", origin, path);
  return path;
};

const commitAll = (cwd: string, message: string): void => {
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "-m", message);
};

const versionAt = (cwd: string, ref: string, manifest = MANIFEST): string =>
  versionIn(git(cwd, "show", `${ref}:${manifest}`));

const above = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  const order = (x ?? []).map((part, i) => part - (y?.[i] ?? 0)).find((d) => d !== 0);
  return order !== undefined && order > 0;
};

const unmerged = (cwd: string): readonly string[] =>
  git(cwd, "diff", "--name-only", "--diff-filter=U")
    .split("\n")
    .filter((line) => line !== "");

const resolve = (cwd: string) => {
  const { mergeResolver: resolver } = parseSettings(readFileSync(join(cwd, SETTINGS_PATH), "utf8"));
  assert.ok(resolver !== null, `${SETTINGS_PATH} names no merge-resolver`);
  return ran(cwd, "bash", "-c", `${resolver} "$@"`, "merge-resolver", ...unmerged(cwd));
};

const conflictWith = (cwd: string, ref: string): readonly string[] => {
  git(cwd, "fetch", "-q", "origin");
  assert.notEqual(ran(cwd, "git", "merge", "--no-ff", "--no-edit", ref).status, 0);
  return unmerged(cwd);
};

const theirsOnMain = (origin: string, name: string, change: (cwd: string) => void): void => {
  const theirs = cloneOf(origin, `${name}-theirs`);
  change(theirs);
  commitAll(theirs, "theirs");
  git(theirs, "push", "-q", "origin", "main");
};

const bumped = (cwd: string, path: string, words: string, where: "top" | "bottom"): void => {
  edit(cwd, path, (text) => {
    const at = where === "bottom" ? text.length : text.indexOf("\n") + 1;
    return `${text.slice(0, at)}\n${words}\n${text.slice(at)}`;
  });
  const bump = ran(cwd, "bash", "tools/plugin-version.sh", "--bump");
  assert.equal(bump.status, 0, bump.stderr);
};

test("two versions of one plugin.json are settled above theirs", () => {
  const origin = originOf("settled");
  const ours = cloneOf(origin, "settled");
  theirsOnMain(origin, "settled", (theirs) => {
    bumped(theirs, WORK, "five words from their side", "top");
  });
  git(ours, "fetch", "-q", "origin");
  bumped(ours, WORK, "three words ours", "bottom");
  commitAll(ours, "ours");
  assert.deepEqual(conflictWith(ours, "origin/main"), [MANIFEST]);
  const result = resolve(ours);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(unmerged(ours), []);
  assert.equal(git(ours, "diff", "--name-only"), "");
  const version = versionIn(readFileSync(join(ours, MANIFEST), "utf8"));
  assert.ok(above(version, versionAt(ours, "MERGE_HEAD")), version);
  assert.equal(ran(ours, "bash", "tools/plugin-version.sh").status, 0);
});

test("another conflicted path exits 1 and changes nothing", () => {
  const origin = originOf("other");
  const ours = cloneOf(origin, "other");
  theirsOnMain(origin, "other", (theirs) => {
    bumped(theirs, WORK, "five words from their side", "top");
    writeFileSync(join(theirs, "notes.txt"), "theirs\n");
  });
  git(ours, "fetch", "-q", "origin");
  bumped(ours, WORK, "three words ours", "bottom");
  writeFileSync(join(ours, "notes.txt"), "ours\n");
  commitAll(ours, "ours");
  assert.deepEqual(conflictWith(ours, "origin/main"), ["notes.txt", MANIFEST]);
  const before = git(ours, "status", "--porcelain");
  const result = resolve(ours);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /notes\.txt/);
  assert.equal(git(ours, "status", "--porcelain"), before);
  assert.deepEqual(unmerged(ours), ["notes.txt", MANIFEST]);
});

test("a plugin.json with a second conflicting field exits 1 and changes nothing", () => {
  const origin = originOf("field");
  const ours = cloneOf(origin, "field");
  theirsOnMain(origin, "field", (theirs) => {
    edit(theirs, MANIFEST, (text) => text.replace(/"description": "[^"]*"/, '"description": "B"'));
    setVersion(theirs, "0.98.0");
  });
  edit(ours, MANIFEST, (text) => text.replace(/"description": "[^"]*"/, '"description": "A"'));
  setVersion(ours, "0.99.0");
  commitAll(ours, "ours");
  assert.deepEqual(conflictWith(ours, "origin/main"), [MANIFEST]);
  const before = git(ours, "status", "--porcelain");
  const result = resolve(ours);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /plugin\.json/);
  assert.equal(git(ours, "status", "--porcelain"), before);
});

test("a version coming in from a branch other than the default branch is never lowered", () => {
  const origin = originOf("side");
  const theirs = cloneOf(origin, "side");
  git(theirs, "switch", "-q", "-c", "side/1");
  setVersion(theirs, "0.99.0");
  commitAll(theirs, "side");
  git(theirs, "push", "-q", "origin", "side/1");
  const ours = cloneOf(origin, "from-side");
  setVersion(ours, "0.98.0");
  commitAll(ours, "ours");
  assert.equal(versionAt(ours, "origin/main"), "0.97.0");
  assert.deepEqual(conflictWith(ours, "origin/side/1"), [MANIFEST]);
  const result = resolve(ours);
  assert.equal(result.status, 0, result.stderr);
  const version = versionIn(readFileSync(join(ours, MANIFEST), "utf8"));
  assert.ok(version === "0.99.0" || above(version, "0.99.0"), version);
});

test("an identical bump of a second plugin is raised above theirs and staged with the settled manifest", () => {
  const origin = originOf("second");
  const ours = cloneOf(origin, "second");
  bumped(ours, DRIVE_README, "three words ours", "bottom");
  setVersion(ours, "0.99.0");
  commitAll(ours, "ours");
  theirsOnMain(origin, "second", (theirs) => {
    bumped(theirs, DRIVE_README, "five words from their side", "top");
    setVersion(theirs, "0.98.0");
  });
  assert.deepEqual(conflictWith(ours, "origin/main"), [MANIFEST]);
  const theirsVersion = versionAt(ours, "MERGE_HEAD", DRIVE_MANIFEST);
  assert.equal(versionAt(ours, "HEAD", DRIVE_MANIFEST), theirsVersion);
  const result = resolve(ours);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(unmerged(ours), []);
  assert.equal(git(ours, "diff", "--name-only"), "");
  const staged = versionAt(ours, "", DRIVE_MANIFEST);
  assert.ok(above(staged, theirsVersion), staged);
});
