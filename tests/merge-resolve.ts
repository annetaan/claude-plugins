import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

type Kind = "manifest" | "ceilings";

type Stages = { readonly base: string; readonly ours: string; readonly theirs: string };

type Write = { readonly path: string; readonly text: string };

const CEILINGS = "tests/role-ceilings.json";
const MANIFEST = /^plugins\/[^/]+\/\.claude-plugin\/plugin\.json$/u;
const VERSION_FIELD = /("version"\s*:\s*")([^"]*)(")/u;
const THREE_INTEGERS = /^(\d+)\.(\d+)\.(\d+)$/u;

const kindOf = (path: string): Kind | null =>
  path === CEILINGS ? "ceilings" : MANIFEST.test(path) ? "manifest" : null;

const partsOf = (text: string): readonly number[] | null => {
  const parts = THREE_INTEGERS.exec(VERSION_FIELD.exec(text)?.[2] ?? "");
  return parts === null ? null : parts.slice(1).map(Number);
};

const higherVersion = (ours: string, theirs: string): string | null => {
  const a = partsOf(ours);
  const b = partsOf(theirs);
  if (a === null || b === null) {
    return null;
  }
  const order = a.map((part, i) => part - (b[i] ?? 0)).find((difference) => difference !== 0);
  return (order !== undefined && order < 0 ? b : a).join(".");
};

const withVersion = (text: string, version: string): string =>
  text.replace(VERSION_FIELD, (_, before: string, _old: string, after: string) =>
    [before, version, after].join(""),
  );

const versionSetAside = (stages: Stages): Stages | null => {
  const version = higherVersion(stages.ours, stages.theirs);
  return version === null
    ? null
    : {
        base: withVersion(stages.base, version),
        ours: withVersion(stages.ours, version),
        theirs: withVersion(stages.theirs, version),
      };
};

const root = join(import.meta.dirname, "..");

const run = (command: string, args: readonly string[], input?: string) =>
  spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    ...(input === undefined ? {} : { input }),
    stdio: ["pipe", "pipe", "inherit"],
  });

const fail = (path: string, why: string): never => {
  process.stderr.write(`merge-resolve: ${path} ${why}\n`);
  process.exit(1);
};

const stage = (n: 1 | 2 | 3, path: string): string => {
  const shown = run("git", ["show", `:${n}:${path}`]);
  return shown.status === 0 ? shown.stdout : fail(path, `has no stage ${n}`);
};

const blob = (text: string): string =>
  run("git", ["hash-object", "-w", "--stdin"], text).stdout.trim();

const settledManifest = (path: string): Write => {
  const aside = versionSetAside({
    base: stage(1, path),
    ours: stage(2, path),
    theirs: stage(3, path),
  });
  if (aside === null) {
    return fail(path, "has no version of three whole numbers on both sides");
  }
  const merged = run("git", [
    "merge-file",
    "-p",
    "--object-id",
    blob(aside.ours),
    blob(aside.base),
    blob(aside.theirs),
  ]);
  return merged.status === 0
    ? { path, text: merged.stdout }
    : fail(path, "still conflicts with the version set aside");
};

const paths = process.argv.slice(2);
const writes = paths.map((path): Write => {
  switch (kindOf(path)) {
    case "manifest":
      return settledManifest(path);
    case "ceilings":
      return { path, text: stage(2, path) };
    default:
      return fail(path, "is no file this command settles");
  }
});

for (const { path, text } of writes) {
  writeFileSync(join(root, path), text);
}
const script = (args: readonly string[]): void => {
  if (run("bash", args).status !== 0) {
    fail(args.join(" "), "failed");
  }
};
if (paths.includes(CEILINGS)) {
  script(["tests/role-words.sh", "--ceilings"]);
}
script(["tests/plugin-version.sh", "--bump"]);
const written = run("git", ["diff", "--name-only"])
  .stdout.split("\n")
  .filter((line) => line !== "");
process.exitCode = run("git", ["add", "--", ...new Set([...paths, ...written])]).status ?? 1;
