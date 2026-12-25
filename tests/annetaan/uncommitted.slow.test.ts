import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  heldBy,
  statusEntries,
  treeFiles,
  type FileAt,
} from "../../plugins/annetaan/scripts/pure/uncommitted.ts";
import { uncommittedIn, type Uncommitted } from "../../plugins/annetaan/scripts/uncommitted.ts";

const tmp = mkdtempSync(join(tmpdir(), "uncommitted-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const env = {
  ...process.env,
  HOME: tmp,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);
const NONE = "0".repeat(40);

const file = (blob: string, mode = "100644"): FileAt => ({ mode, blob });

test("statusEntries reads tracked, untracked, unmerged and submodule records", () => {
  const out = [
    `1 .M N... 100644 100644 100755 ${A} ${A} a b.txt`,
    `1 AD N... 000000 100644 000000 ${NONE} ${B} new`,
    `1 D. N... 100644 000000 000000 ${A} ${NONE} gone`,
    "? x y\nz",
    `u UU N... 100644 100644 100644 100644 ${A} ${B} ${C} both ways`,
    `1 .M S.M. 160000 160000 160000 ${A} ${A} sub`,
  ]
    .map((record) => `${record}\0`)
    .join("");
  assert.deepEqual(statusEntries(out), [
    {
      kind: "tracked",
      path: "a b.txt",
      line: " M a b.txt",
      base: file(A),
      index: file(A),
      workingMode: "100755",
      workingIsIndex: false,
    },
    {
      kind: "tracked",
      path: "new",
      line: "AD new",
      base: null,
      index: file(B),
      workingMode: null,
      workingIsIndex: false,
    },
    {
      kind: "tracked",
      path: "gone",
      line: "D  gone",
      base: file(A),
      index: null,
      workingMode: null,
      workingIsIndex: true,
    },
    { kind: "untracked", path: "x y\nz", line: "?? x y\nz" },
    { kind: "other", path: "both ways", line: "UU both ways" },
    { kind: "other", path: "sub", line: " M sub" },
  ]);
  assert.deepEqual(statusEntries(""), []);
});

test("treeFiles maps each path to its mode and blob", () => {
  const out = [`100644 blob ${A}\ta b`, `100755 blob ${B}\td/e\tf`, `160000 commit ${C}\tsub`]
    .map((record) => `${record}\0`)
    .join("");
  assert.deepEqual(
    [...treeFiles(out)],
    [
      ["a b", file(A)],
      ["d/e\tf", file(B, "100755")],
      ["sub", file(C, "160000")],
    ],
  );
});

const verdicts: readonly (readonly [string, FileAt, FileAt, FileAt, ReturnType<typeof heldBy>])[] =
  [
    ["the version is the target's", file(A), file(B), file(B), "held"],
    ["the version is HEAD's", file(A), file(B), file(A), "held"],
    ["deleted on both sides", file(A), null, null, "held"],
    ["deleted here only", file(A), file(A), null, "lost"],
    ["deleted on the target only", file(A), null, file(B), "lost"],
    ["added on both sides with other content", null, file(A), file(B), "lost"],
    ["added here only", null, null, file(A), "lost"],
    ["a symlink here", file(A), file(A), file(B, "120000"), "lost"],
    ["a symlink on the target", file(A), file(C, "120000"), file(B), "lost"],
    ["a mode neither side has", file(A), file(B), file(B, "100755"), "lost"],
    ["the target's mode on HEAD's content", file(A), file(B, "100755"), file(A, "100755"), "held"],
    ["HEAD's mode on the target's content", file(A), file(B, "100755"), file(B), "held"],
    ["three contents", file(A), file(B), file(C), "merge"],
  ];

for (const [name, base, ours, version, expected] of verdicts) {
  test(`heldBy: ${name} is ${expected}`, () => {
    assert.equal(heldBy(base, ours, version), expected);
  });
}

const gitResult = (cwd: string, ...args: readonly string[]) =>
  spawnSync("git", args, { cwd, env, encoding: "utf8" });

const git = (cwd: string, ...args: readonly string[]): string => {
  const result = gitResult(cwd, ...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

const LINES = Array.from({ length: 12 }, (_, i) => `l${i + 1}`);

const text = (edits: Readonly<Record<number, string>> = {}): string =>
  LINES.map((line, i) => `${edits[i + 1] ?? line}\n`).join("");

type Step = (repo: string) => void;

const write =
  (path: string, content: string | Uint8Array): Step =>
  (repo) => {
    writeFileSync(join(repo, path), content);
  };

const remove =
  (path: string): Step =>
  (repo) => {
    rmSync(join(repo, path));
  };

const executable =
  (path: string): Step =>
  (repo) => {
    chmodSync(join(repo, path), 0o755);
  };

const inGit =
  (...args: readonly string[]): Step =>
  (repo) => {
    git(repo, ...args);
  };

type Scenario = {
  readonly base?: readonly Step[];
  readonly target?: readonly Step[];
  readonly work: readonly Step[];
};

const prepared = ({ base = [], target = [], work }: Scenario): string => {
  const repo = mkdtempSync(join(tmp, "repo-"));
  const apply = (steps: readonly Step[]): void => {
    for (const step of steps) {
      step(repo);
    }
  };
  const commit = (message: string): void => {
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "--allow-empty", "-m", message);
  };
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "core.autocrlf", "false");
  git(repo, "config", "core.excludesFile", "/dev/null");
  git(repo, "config", "core.attributesFile", "/dev/null");
  apply([write("f", text()), ...base]);
  commit("base");
  git(repo, "switch", "-q", "-c", "target");
  apply(target);
  commit("target");
  git(repo, "switch", "-q", "main");
  apply(work);
  return repo;
};

const settled = (...paths: readonly string[]): Uncommitted => ({ settled: paths, lost: [] });
const lost = (...lines: readonly string[]): Uncommitted => ({ settled: [], lost: lines });

const X = write("f", text({ 3: "X" }));
const bytes = (...values: readonly number[]): Uint8Array => new Uint8Array(values);
const invalid = (byte: number): Uint8Array => bytes(0x82, byte, 10, 97, 10, 98, 10, 99, 10);

const scenarios: readonly (readonly [string, Scenario, Uncommitted])[] = [
  ["nothing changed", { target: [X], work: [] }, settled()],
  ["the same change", { target: [X], work: [X] }, settled("f")],
  [
    "another line changed on the target too",
    { target: [write("f", text({ 3: "X", 10: "Y" }))], work: [X] },
    settled("f"),
  ],
  [
    "an adjacent line changed on the target too",
    { target: [write("f", text({ 3: "X", 4: "Y" }))], work: [X] },
    lost(" M f"),
  ],
  ["a conflict", { target: [write("f", text({ 3: "Z" }))], work: [X] }, lost(" M f")],
  [
    "a held and a lost line in one file",
    { target: [X], work: [write("f", text({ 3: "X", 10: "Q" }))] },
    lost(" M f"),
  ],
  [
    "staged content held nowhere under a held working file",
    { target: [X], work: [write("f", text({ 8: "S" })), inGit("add", "f"), X] },
    lost("MM f"),
  ],
  [
    "a held staged change under a working file back at HEAD",
    { target: [X], work: [X, inGit("add", "f"), write("f", text())] },
    settled("f"),
  ],
  [
    "an equal untracked file",
    { target: [write("n m", "n\n")], work: [write("n m", "n\n")] },
    settled("n m"),
  ],
  [
    "a differing untracked file",
    { target: [write("n", "n\n")], work: [write("n", "o\n")] },
    lost("?? n"),
  ],
  ["an untracked file the target lacks", { work: [write("n", "n\n")] }, lost("?? n")],
  [
    "an untracked file differing only in its executable bit",
    { target: [write("n", "n\n")], work: [write("n", "n\n"), executable("n")] },
    lost("?? n"),
  ],
  ["a file deleted on both sides", { target: [remove("f")], work: [remove("f")] }, settled("f")],
  ["a file deleted here only", { work: [remove("f")] }, lost(" D f")],
  ["an edited file the target deleted", { target: [remove("f")], work: [X] }, lost(" M f")],
  [
    "a file removed from the index and kept, which the target deleted",
    { target: [remove("f")], work: [inGit("rm", "-q", "--cached", "f")] },
    lost("?? f"),
  ],
  [
    "an equal binary",
    {
      base: [write("b", bytes(0, 1, 1))],
      target: [write("b", bytes(0, 1, 2))],
      work: [write("b", bytes(0, 1, 2))],
    },
    settled("b"),
  ],
  [
    "a differing binary",
    {
      base: [write("b", bytes(0, 1, 1))],
      target: [write("b", bytes(0, 1, 2))],
      work: [write("b", bytes(0, 1, 3))],
    },
    lost(" M b"),
  ],
  [
    "a file differing only in one byte that is not UTF-8",
    {
      base: [write("s", invalid(0xa2))],
      target: [write("s", invalid(0xa0))],
      work: [write("s", invalid(0xa1))],
    },
    lost(" M s"),
  ],
  [
    "a symlink in place of a file",
    {
      work: [
        remove("f"),
        (repo) => {
          symlinkSync("g", join(repo, "f"));
        },
      ],
    },
    lost(" T f"),
  ],
  [
    "an untracked symlink to a file with the target's content",
    {
      base: [write("g", "n\n")],
      target: [write("n", "n\n")],
      work: [
        (repo) => {
          symlinkSync("g", join(repo, "n"));
        },
      ],
    },
    lost("?? n"),
  ],
  [
    "an unmerged path",
    {
      target: [write("f", text({ 3: "Z" }))],
      work: [
        X,
        inGit("commit", "-q", "-a", "-m", "x"),
        (repo) => {
          assert.equal(gitResult(repo, "merge", "-q", "target").status, 1);
        },
      ],
    },
    lost("UU f"),
  ],
  [
    "a nested repository",
    {
      work: [
        (repo) => {
          mkdirSync(join(repo, "nested"));
          git(join(repo, "nested"), "init", "-q");
          writeFileSync(join(repo, "nested/x"), "x\n");
        },
      ],
    },
    lost("?? nested/"),
  ],
  [
    "a filter that fails",
    {
      target: [X],
      work: [
        X,
        write(".git/info/attributes", "f filter=broken\n"),
        inGit("config", "filter.broken.clean", "false"),
        inGit("config", "filter.broken.required", "true"),
      ],
    },
    lost(" M f"),
  ],
];

for (const [name, scenario, expected] of scenarios) {
  test(`uncommittedIn: ${name}`, () => {
    assert.deepEqual(uncommittedIn(prepared(scenario), "target"), expected);
  });
}

test("uncommittedIn names a held and a lost file apart", () => {
  const repo = prepared({ target: [X], work: [X, write("n", "n\n")] });
  assert.deepEqual(uncommittedIn(repo, "target"), { settled: ["f"], lost: ["?? n"] });
});

test("uncommittedIn without a target loses every change and writes no object", () => {
  const repo = prepared({ target: [X], work: [write("f", text({ 3: "new" })), write("n", "n\n")] });
  const objects = (): readonly string[] =>
    readdirSync(join(repo, ".git/objects"), { recursive: true, encoding: "utf8" }).toSorted();
  const before = objects();
  assert.deepEqual(uncommittedIn(repo, null), lost(" M f", "?? n"));
  assert.deepEqual(objects(), before);
});

test("uncommittedIn counts no stash as a change when status.showStash is set", () => {
  const repo = prepared({ work: [X, inGit("stash", "push", "-q")] });
  git(repo, "config", "status.showStash", "true");
  assert.deepEqual(uncommittedIn(repo, "target"), settled());
});
