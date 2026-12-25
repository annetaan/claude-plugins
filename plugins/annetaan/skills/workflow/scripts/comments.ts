import { cpSync, existsSync, lstatSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { environment, git, run, type RunOptions } from "../../../scripts/command.ts";
import { settled, start } from "../../../scripts/command-line.ts";
import { command, optional, present, text, type Form } from "../../../scripts/pure/arguments.ts";
import { Failure, type Output } from "../../../scripts/status.ts";
import {
  addedLines,
  buildReport,
  changedPaths,
  checkOf,
  judge,
  languageOf,
  type Args,
  type Judged,
  type Language,
  type Scanned,
} from "./pure/comment-check.ts";
import { nulSplit } from "../../../scripts/pure/include-rules.ts";

const regularFile = (path: string): boolean => {
  try {
    return lstatSync(path).isFile();
  } catch {
    return false;
  }
};

const decoder = new TextDecoder("utf-8", { fatal: true });

const judgeFile = (language: Language, path: string): Judged => {
  let source: string;
  try {
    source = decoder.decode(readFileSync(path));
  } catch (error) {
    if (error instanceof TypeError) {
      return { read: false };
    }
    throw error;
  }
  return judge(language, source);
};

const scratchIndex = (top: string, untracked: readonly string[], scratch: string): RunOptions => {
  const index = join(scratch, "index");
  const real = resolve(top, git(top, ["rev-parse", "--git-path", "index"]).trim());
  if (existsSync(real)) {
    cpSync(real, index, { preserveTimestamps: true });
  }
  const options = { env: environment({ GIT_INDEX_FILE: index }) };
  if (untracked.length > 0) {
    git(
      top,
      ["--literal-pathspecs", "add", "-N", "--pathspec-from-file=-", "--pathspec-file-nul"],
      { ...options, input: untracked.map((path) => `${path}\0`).join("") },
    );
  }
  return options;
};

const scan = (
  top: string,
  args: Args,
  names: readonly string[],
  origins: ReadonlyMap<string, string>,
  options: RunOptions,
): readonly Scanned[] =>
  [...new Set(names)].toSorted().flatMap((path) => {
    const language = languageOf(path);
    const full = join(top, path);
    if (language === null || !regularFile(full)) {
      return [];
    }
    const added = args.every
      ? null
      : addedLines(
          git(
            top,
            [
              "--literal-pathspecs",
              "diff",
              "-U0",
              "-M",
              "--no-color",
              "--no-ext-diff",
              args.ref,
              "--",
              origins.get(path) ?? path,
              path,
            ],
            options,
          ),
        );
    return [{ path, judged: judgeFile(language, full), added }];
  });

const report = (top: string, args: Args, scratch: string): Output => {
  const untracked = nulSplit(git(top, ["ls-files", "-z", "--others", "--exclude-standard"]));
  const sortedUntracked = [...new Set(untracked)].toSorted();
  let files: readonly Scanned[];
  if (args.every) {
    const names = [...nulSplit(git(top, ["ls-files", "-z"])), ...sortedUntracked];
    files = scan(top, args, names, new Map(), {});
  } else {
    if (
      run(["git", "-C", top, "rev-parse", "--verify", "--quiet", `${args.ref}^{commit}`]).code !== 0
    ) {
      throw new Failure(`unknown ref: ${args.ref}`);
    }
    const options = scratchIndex(top, sortedUntracked, scratch);
    const origins = changedPaths(
      nulSplit(
        git(top, ["diff", "-z", "--name-status", "-M", "--diff-filter=d", args.ref, "--"], options),
      ),
    );
    files = scan(top, args, [...origins.keys()], origins, options);
  }
  const built = buildReport(args, files);
  const out = `${JSON.stringify(built, null, 1)}\n`;
  return built.status === "found" ? { out, code: 1 } : out;
};

const checked = (args: Args): Output => {
  const toplevel = run(["git", "rev-parse", "--show-toplevel"]);
  if (toplevel.code !== 0) {
    throw new Failure("not inside a git work tree");
  }
  const scratch = mkdtempSync(join(tmpdir(), "comments-"));
  try {
    return report(toplevel.stdout.trim(), args, scratch);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};

const FORM: Form<Output> = {
  script: "comments",
  lead: `Prints one JSON object. Exit 0 means clean, 1 that comments were found, and 2 a usage error or an unexpected
failure.`,
  command: command({
    about: `Find the comments in the files that differ from <ref>, HEAD by default, untracked files included, or with
--all in every file of the work tree. --library lists the doc comments under doc.`,
    takes: { ref: optional(text("ref")) },
    flags: { "--library": present, "--all": present },
    run: (given) => checked(settled(checkOf(given["--library"], given["--all"], given.ref))),
  }),
  tail: "",
};

start(import.meta.url, FORM, { usage: 2, failure: 2 });
