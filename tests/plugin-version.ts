import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

type Version = readonly [number, number, number];

type Outcome = { readonly ok: boolean; readonly line: string };

const THREE_INTEGERS = /^(\d+)\.(\d+)\.(\d+)$/;
const VERSION_FIELD = /("version"\s*:\s*")[^"]*(")/;

const parseVersion = (text: string): Version | null => {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return null;
  }
  const version: unknown = (data as Readonly<Record<string, unknown>>)["version"];
  if (typeof version !== "string") {
    return null;
  }
  const parts = THREE_INTEGERS.exec(version);
  if (parts === null) {
    return null;
  }
  return [Number(parts[1]), Number(parts[2]), Number(parts[3])];
};

const compareVersions = (a: Version, b: Version): number =>
  a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

const withVersion = (text: string, next: string): string =>
  text.replace(VERSION_FIELD, (_, before: string, after: string) => `${before}${next}${after}`);

const root = join(import.meta.dirname, "..");

const fail = (message: string): never => {
  process.stderr.write(`FAIL: ${message}\n`);
  process.exit(1);
};

const git = (args: readonly string[]): string | null => {
  const result = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  return result.status === 0 ? result.stdout : null;
};

const gitOrExit = (args: readonly string[]): string => git(args) ?? process.exit(1);

const args = process.argv.slice(2);
if (!(args.length === 0 || (args.length === 1 && args[0] === "--bump"))) {
  fail("usage: bash tests/plugin-version.sh [--bump]");
}
const bump = args.length === 1;

const defaultBranch =
  git(["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"])?.trim() || "origin/main";
if (git(["rev-parse", "-q", "--verify", `${defaultBranch}^{commit}`]) === null) {
  fail(`${defaultBranch} does not name a commit`);
}
const merging = git(["rev-parse", "-q", "--verify", "MERGE_HEAD"]) !== null;
const base =
  git(["merge-base", defaultBranch, "HEAD", ...(merging ? ["MERGE_HEAD"] : [])])?.trim() ??
  fail(`HEAD has no merge base with ${defaultBranch}`);

const readText = (path: string): string | null => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

const checkPlugin = (plugin: string): Outcome => {
  const manifest = `${plugin}/.claude-plugin/plugin.json`;
  const changed = gitOrExit(["diff", "--name-only", base, "--", plugin]);
  const untracked = gitOrExit(["ls-files", "--others", "--exclude-standard", "--", plugin]);
  if (changed === "" && untracked === "") {
    return { ok: true, line: `ok: nothing under ${plugin} differs from ${defaultBranch}` };
  }

  const refs = [
    { ref: base, where: "at the merge base" },
    { ref: defaultBranch, where: `on ${defaultBranch}` },
  ].filter(({ ref }) => gitOrExit(["ls-tree", "--name-only", ref, "--", manifest]) !== "");
  const floors: Version[] = [];
  for (const { ref, where } of refs) {
    const version = parseVersion(git(["show", `${ref}:${manifest}`]) ?? "");
    if (version === null) {
      return { ok: false, line: `FAIL: ${manifest} ${where} has no usable version` };
    }
    floors.push(version);
  }

  const manifestPath = join(root, manifest);
  const text = readText(manifestPath) ?? "";
  const current = parseVersion(text);
  if (current === null) {
    return { ok: false, line: `FAIL: ${manifest} in the working tree has no usable version` };
  }
  const currentText = (JSON.parse(text) as { readonly version: string }).version;

  const floor = floors.reduce<Version | null>(
    (high, version) => (high === null || compareVersions(version, high) > 0 ? version : high),
    null,
  );
  if (floor === null) {
    return { ok: true, line: `ok: ${manifest} is ${currentText}, new on this branch` };
  }
  const floorText = floor.join(".");
  if (compareVersions(current, floor) > 0) {
    return { ok: true, line: `ok: ${manifest} is ${currentText}, above ${floorText}` };
  }
  if (!bump) {
    return {
      ok: false,
      line: `FAIL: ${manifest} is ${currentText}, not above ${floorText}; run bash tests/plugin-version.sh --bump`,
    };
  }
  const next = `${floor[0]}.${floor[1] + 1}.0`;
  writeFileSync(manifestPath, withVersion(text, next));
  return { ok: true, line: `bumped: ${manifest} is ${next}` };
};

const plugins = readdirSync(join(root, "plugins"))
  .toSorted()
  .map((name) => `plugins/${name}`)
  .filter((plugin) => statSync(join(root, plugin)).isDirectory());

let failed = false;
for (const plugin of plugins) {
  const outcome = checkPlugin(plugin);
  if (outcome.ok) {
    process.stdout.write(`${outcome.line}\n`);
  } else {
    process.stderr.write(`${outcome.line}\n`);
    failed = true;
  }
}
process.exitCode = failed ? 1 : 0;
