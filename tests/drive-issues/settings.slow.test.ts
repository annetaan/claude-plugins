import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { stampOf } from "../../plugins/drive-issues/skills/settings/scripts/pure/proposal.ts";
import {
  parseSettings,
  SETTINGS_PATH,
} from "../../plugins/drive-issues/scripts/pure/drive-settings.ts";
import { resolveSkill } from "../../plugins/drive-issues/skills/drive/scripts/pure/skills.ts";
import { gitEnvironment, gitWith, temporaryDirectory } from "../helpers/git-repository.ts";

process.env["TZ"] = "Asia/Tokyo";

const scripts = join(import.meta.dirname, "../../plugins/drive-issues/skills/settings/scripts");

const tmp = realpathSync(temporaryDirectory("drive-issues-settings"));

const home = join(tmp, "home");
const config = join(tmp, "config");
const bin = join(tmp, "bin");
const answers = join(tmp, "answers");
const ghLog = join(answers, "log");
for (const dir of [config, bin]) {
  mkdirSync(dir);
}

const answered = (file: string): string => join(answers, file);

writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
echo "$*" >> "${ghLog}"
case "$1 $2" in
  "--version ") echo "gh version 2.99.0 (2026-01-01)" ;;
  "auth status")
    if [ -f "${answered("no-auth")}" ]; then echo "You are not logged in" >&2; exit 1; fi ;;
  "repo view")
    if [ ! -f "${answered("repo.json")}" ]; then echo "no such repository" >&2; exit 1; fi
    cat "${answered("repo.json")}" ;;
  "pr list")
    if [ -f "${answered("list.json")}" ]; then cat "${answered("list.json")}"; else echo '[]'; fi ;;
  "pr create")
    if [ -f "${answered("no-create")}" ]; then echo "pull request create failed" >&2; exit 1; fi
    echo "Creating pull request"
    echo "https://github.com/test/repo/pull/42" ;;
  *) echo "fake gh: unexpected call: $*" >&2; exit 1 ;;
esac
`,
  { mode: 0o755 },
);
writeFileSync(
  join(bin, "claude"),
  `#!/usr/bin/env bash
if [ ! -f "${answered("plugins.json")}" ]; then echo "no list" >&2; exit 1; fi
cat "${answered("plugins.json")}"
`,
  { mode: 0o755 },
);

const env = {
  ...gitEnvironment(home),
  PATH: `${bin}:${process.env["PATH"] ?? ""}`,
  CLAUDE_CONFIG_DIR: config,
};

const { git } = gitWith(env);

type Script = "settings" | "worktree";

const ran = (
  cwd: string,
  script: Script,
  args: readonly string[],
  more: Readonly<Record<string, string>> = {},
) =>
  spawnSync("bash", [join(scripts, `${script}.sh`), ...args], {
    cwd,
    env: { ...env, ...more },
    encoding: "utf8",
  });

type Out = Readonly<Record<string, unknown>>;

const printed = (cwd: string, script: Script, ...args: readonly string[]): Out => {
  const result = ran(cwd, script, args);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Out;
};

const worktreeSh = (main: string, ...args: readonly string[]): Out =>
  printed(main, "worktree", ...args);

const failed = (cwd: string, script: Script, ...args: readonly string[]): string => {
  const result = ran(cwd, script, args);
  assert.equal(result.status, 1, result.stdout);
  assert.equal(result.stdout, "");
  return result.stderr;
};

const answer = (file: string, text: string): void => {
  writeFileSync(answered(file), text);
};

const ENTRY = `skills:
  - label: ex-workflow
    skill: annetaan:ex-workflow
    for: Every change
    default: true
`;

const FULL = `---
runs: 3
exclude-labels: [idea]
other: kept
settled-files: [package-lock.json]
${ENTRY}---

# Why

The body.
`;

const written = (dir: string, path: string, text: string): void => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};

type Clone = { readonly main: string; readonly origin: string };

const setup = (settings: string | null = null): Clone => {
  rmSync(answers, { recursive: true, force: true });
  mkdirSync(answers);
  const root = mkdtempSync(join(tmp, "clone-"));
  const origin = join(root, "origin.git");
  const main = join(root, "work");
  git(root, "init", "-q", "--bare", "-b", "main", origin);
  git(root, "init", "-q", "-b", "main", main);
  written(main, "README.md", "readme\n");
  if (settings !== null) {
    written(main, SETTINGS_PATH, settings);
  }
  git(main, "add", ".");
  git(main, "commit", "-q", "-m", "init");
  git(main, "remote", "add", "origin", origin);
  git(main, "push", "-q", "origin", "main");
  return { main, origin };
};

type Created = { readonly name: string; readonly worktree: string; readonly branch: string };

const created = (main: string): Created => {
  const { status, name, worktree } = worktreeSh(main, "create", "main");
  assert.equal(status, "ready");
  assert.ok(typeof name === "string" && typeof worktree === "string");
  return { name, worktree, branch: `drive-settings/${name.slice("propose-".length)}` };
};

const changed = (main: string, text = FULL): Created => {
  const made = created(main);
  written(made.worktree, SETTINGS_PATH, text);
  return made;
};

const proposeArgs = (name: string): readonly string[] => [
  "propose",
  name,
  "main",
  "--subject",
  "Set the drive up",
  "--title",
  "Set the drive up (title)",
  "--body",
  "/tmp/body.md",
];

const proposed = (main: string, name: string): Out => worktreeSh(main, ...proposeArgs(name));

const branches = (where: string): string =>
  git(where, "for-each-ref", "--format=%(refname:short)", "refs/heads/drive-settings").trim();

const isGone = (main: string, { worktree }: Created): boolean =>
  !existsSync(worktree) &&
  !git(main, "worktree", "list").includes(worktree) &&
  branches(main) === "";

const pull = (number: number, headRefName: string) => ({
  number,
  url: `https://github.com/test/repo/pull/${number}`,
  headRefName,
});

const OPEN = JSON.stringify([
  pull(5, "drive-settings/a"),
  pull(8, "drive-settings/b"),
  pull(9, "settings/c"),
  pull(10, "drive-settings-d"),
]);

test("show prints each part with its value and its lines", () => {
  const { main } = setup(FULL);
  assert.deepEqual(printed(tmp, "settings", "show", main), {
    status: "ok",
    ref: "origin/main",
    warning: null,
    file: true,
    ...parseSettings(FULL),
  });
  assert.deepEqual(printed(main, "settings", "show", ".")["runs"], {
    lines: ["runs: 3"],
    value: 3,
  });
});

test("show prints args on each entry, empty where the entry has none", () => {
  const args = '    args: "fast level=high"\n';
  const second = `  - label: docs\n    skill: acme:docs\n${args}    for: Documents\n`;
  const { main } = setup(`---\n${ENTRY}${second}---\n`);
  assert.deepEqual(printed(main, "settings", "show", ".")["skills"], {
    lines: `${ENTRY}${second}`.trimEnd().split("\n"),
    value: [
      {
        label: "ex-workflow",
        skill: "annetaan:ex-workflow",
        args: "",
        for: "Every change",
        default: true,
      },
      {
        label: "docs",
        skill: "acme:docs",
        args: "fast level=high",
        for: "Documents",
        default: false,
      },
    ],
  });
});

test("show without a file has a problem of skills alone, and does not see the working tree", () => {
  const { main } = setup();
  written(main, SETTINGS_PATH, FULL);
  assert.deepEqual(printed(main, "settings", "show", "."), {
    status: "ok",
    ref: "origin/main",
    warning: null,
    file: false,
    runs: { lines: [], value: null },
    excludeLabels: { lines: [], value: [] },
    settledFiles: { lines: [], value: [] },
    skills: { lines: [], problems: [`${SETTINGS_PATH}: the file is missing`] },
  });
});

test("show gives the lines of a skills list that breaks a rule verbatim", () => {
  const bad = ENTRY.replace("    default: true\n", "    default:   yes\n");
  const { main } = setup(`---\n${bad}---\n`);
  const { file, skills } = printed(main, "settings", "show", ".");
  assert.equal(file, true);
  assert.deepEqual(skills, {
    lines: bad.trimEnd().split("\n"),
    problems: [
      `${SETTINGS_PATH}: skills entry 1 (ex-workflow): default is not true or false`,
      `${SETTINGS_PATH}: skills needs default: true on exactly one entry, and 0 have it`,
    ],
  });
});

test("show has a null ref and a warning when origin cannot be read", () => {
  const { main, origin } = setup(FULL);
  rmSync(origin, { recursive: true });
  const { ref, warning, file } = printed(main, "settings", "show", ".");
  assert.deepEqual([ref, file], [null, false]);
  assert.match(String(warning), /^cannot tell origin's default branch: .+/u);
});

test("settings exits 1 outside a clone and on wrong arguments", () => {
  const { main } = setup();
  assert.match(failed(tmp, "settings", "show", tmp), /not a git repository/u);
  assert.match(failed(tmp, "settings", "skill", tmp, "own"), /not a git repository/u);
  for (const args of [["show"], ["show", main, "x"], ["skill", main], ["skill", main, "a", "b"]]) {
    assert.match(failed(main, "settings", ...args), /usage: settings\.sh/u);
  }
});

test("skill finds one of a plugin, of the repository and of the user, and none that is not installed", () => {
  const { main } = setup();
  const skillIn = (dir: string, name: string): string => {
    const path = join("skills", name, "SKILL.md");
    written(dir, path, `# ${name}\n`);
    return join(dir, path);
  };
  const plugin = (id: string, enabled: boolean) => ({
    id,
    version: "1.0.0",
    scope: "user",
    enabled,
    installPath: join(tmp, "plugins", id),
  });
  const ofPlugin = skillIn(join(tmp, "plugins/acme@shop"), "fix");
  skillIn(join(tmp, "plugins/off@shop"), "fix");
  const ofProject = skillIn(join(main, ".claude"), "both");
  skillIn(config, "both");
  const ofUser = skillIn(config, "own");
  answer("plugins.json", JSON.stringify([plugin("acme@shop", true), plugin("off@shop", false)]));
  const linked = join(main, "../linked");
  git(main, "worktree", "add", "-q", "--detach", linked);
  for (const [name, path] of [
    ["acme:fix", ofPlugin],
    ["off:fix", null],
    ["acme:other", null],
    ["both", ofProject],
    ["own", ofUser],
    ["gone", null],
  ] as const) {
    assert.deepEqual(printed(tmp, "settings", "skill", linked, name), { status: "ok", path });
  }
  rmSync(answered("plugins.json"));
  assert.equal(
    failed(main, "settings", "skill", main, "acme:fix"),
    "settings: cannot read the installed plugins: exit 1: no list\n",
  );
  assert.equal(printed(main, "settings", "skill", main, "own")["path"], ofUser);
});

test("start prints the main worktree and the default branch, or stops", () => {
  const { main } = setup();
  const stopsWith = (cwd: string, reason: string, message: RegExp): void => {
    const out = worktreeSh(cwd, "start");
    assert.deepEqual([out["status"], out["reason"]], ["stop", reason]);
    assert.match(String(out["message"]), message);
  };
  stopsWith(main, "repo", /no such repository/u);
  answer("repo.json", JSON.stringify({ defaultBranchRef: { name: "" } }));
  stopsWith(main, "repo", /no default branch/u);
  answer("repo.json", JSON.stringify({ defaultBranchRef: { name: "trunk" } }));
  assert.deepEqual(worktreeSh(main, "start"), { status: "ok", main, defaultBranch: "trunk" });
  answer("no-auth", "");
  stopsWith(main, "gh-auth", /You are not logged in/u);
  stopsWith(tmp, "not-a-repo", /not inside a git repository/u);
  git(main, "remote", "remove", "origin");
  stopsWith(main, "no-origin", /no remote named origin/u);
});

test("start stops when gh is not installed", () => {
  const { main } = setup();
  const without = join(tmp, "without-gh");
  mkdirSync(without);
  for (const name of ["bash", "git", "dirname", basename(process.execPath)]) {
    const path = spawnSync("which", [name], { encoding: "utf8" }).stdout.trim();
    writeFileSync(join(without, name), `#!/bin/sh\nexec '${path || process.execPath}' "$@"\n`, {
      mode: 0o755,
    });
  }
  const result = ran(main, "worktree", ["start"], { PATH: without });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).reason, "gh");
});

test("create adds a detached worktree on a free name and one line to info/exclude", () => {
  const { main } = setup();
  const now = Date.now();
  const stamps = [now, now + 60_000].map((at) => stampOf(new Date(at)));
  for (const stamp of stamps) {
    mkdirSync(join(main, ".claude/worktrees", `propose-${stamp}`), { recursive: true });
  }
  const exclude = join(main, ".git/info/exclude");
  writeFileSync(exclude, "mine");
  const [first, second] = [created(main), created(main)];
  assert.ok(
    stamps.some((stamp) => first.name === `propose-${stamp}-2`),
    first.name,
  );
  assert.notEqual(second.name, first.name);
  assert.equal(first.worktree, join(main, ".claude/worktrees", first.name));
  assert.equal(git(first.worktree, "branch", "--show-current"), "");
  assert.equal(git(first.worktree, "rev-parse", "HEAD"), git(main, "rev-parse", "origin/main"));
  assert.equal(readFileSync(exclude, "utf8"), "mine\n.claude/worktrees/\n");
  assert.equal(git(main, "status", "--porcelain"), "");
});

test("create starts from what origin holds now", () => {
  const { main, origin } = setup();
  const other = join(main, "../other");
  git(tmp, "clone", "-q", origin, other);
  written(other, SETTINGS_PATH, FULL);
  git(other, "add", ".");
  git(other, "commit", "-q", "-m", "settings");
  git(other, "push", "-q", "origin", "main");
  assert.equal(readFileSync(join(created(main).worktree, SETTINGS_PATH), "utf8"), FULL);
});

test("create stops on a branch origin does not have and on an origin that does not answer", () => {
  const { main, origin } = setup();
  assert.equal(worktreeSh(main, "create", "gone")["reason"], "base-missing");
  rmSync(origin, { recursive: true });
  const out = worktreeSh(main, "create", "main");
  assert.equal(out["reason"], "fetch-failed");
  assert.match(String(out["message"]), /^cannot fetch main from origin: .+/su);
  assert.ok(!existsSync(join(main, ".claude/worktrees")));
});

test("proposal prints the newest open pull request from drive-settings/*, and null without one", () => {
  const { main } = setup();
  answer("list.json", OPEN);
  assert.deepEqual(worktreeSh(main, "proposal", "main"), {
    status: "ok",
    pr: { number: 8, url: "https://github.com/test/repo/pull/8" },
  });
  answer("list.json", JSON.stringify([pull(9, "settings/c")]));
  assert.deepEqual(worktreeSh(main, "proposal", "main"), { status: "ok", pr: null });
  assert.match(readFileSync(ghLog, "utf8"), /^pr list --state open --base main /u);
});

test("propose opens a pull request with the settings file alone, also where git ignores it", () => {
  const { main, origin } = setup();
  writeFileSync(join(main, ".gitignore"), ".claude/\n");
  git(main, "add", ".gitignore");
  git(main, "commit", "-q", "-m", "ignore");
  git(main, "push", "-q", "origin", "main");
  const made = changed(main);
  writeFileSync(join(made.worktree, "README.md"), "changed\n");
  writeFileSync(join(made.worktree, "other.txt"), "other\n");
  git(made.worktree, "add", "other.txt");
  assert.deepEqual(proposed(main, made.name), {
    status: "opened",
    branch: made.branch,
    number: 42,
    url: "https://github.com/test/repo/pull/42",
  });
  assert.equal(
    git(origin, "log", "--format=%s", "--name-only", `main..${made.branch}`).trim(),
    `Set the drive up\n\n${SETTINGS_PATH}`,
  );
  assert.equal(git(origin, "show", `${made.branch}:${SETTINGS_PATH}`), FULL);
  assert.equal(
    readFileSync(ghLog, "utf8").trim().split("\n").at(-1),
    `pr create --base main --head ${made.branch} --title Set the drive up (title) --body-file /tmp/body.md`,
  );
  assert.equal(git(made.worktree, "status", "--porcelain"), " M README.md\nA  other.txt\n");
});

test("propose stops unchanged with nothing committed, and remove then needs no --discard", () => {
  const { main } = setup(FULL);
  const made = changed(main);
  assert.equal(proposed(main, made.name)["reason"], "unchanged");
  assert.equal(branches(main), "");
  assert.deepEqual(worktreeSh(main, "remove", made.name), { status: "removed" });
  assert.ok(isGone(main, made));
});

test("propose stops exists on an open proposal and pushes nothing", () => {
  const { main, origin } = setup();
  const made = changed(main);
  answer("list.json", OPEN);
  const { message, ...out } = proposed(main, made.name);
  assert.deepEqual(out, {
    status: "stop",
    reason: "exists",
    branch: made.branch,
    number: 8,
    url: "https://github.com/test/repo/pull/8",
  });
  assert.match(String(message), /#8/u);
  assert.equal(branches(origin), "");
  assert.equal(git(made.worktree, "show", `HEAD:${SETTINGS_PATH}`), FULL);
});

test("a commit whose push was refused stays until remove gets --discard", () => {
  const { main, origin } = setup();
  const made = changed(main);
  writeFileSync(join(origin, "hooks/pre-receive"), "#!/bin/sh\necho rejected >&2\nexit 1\n", {
    mode: 0o755,
  });
  const out = proposed(main, made.name);
  assert.deepEqual([out["reason"], out["branch"]], ["push-failed", made.branch]);
  assert.match(String(out["message"]), /rejected/u);
  assert.equal(branches(origin), "");
  const kept = worktreeSh(main, "remove", made.name);
  assert.deepEqual([kept["status"], kept["reason"]], ["stop", "unpushed"]);
  assert.equal(git(made.worktree, "show", `${made.branch}:${SETTINGS_PATH}`), FULL);
  assert.deepEqual(worktreeSh(main, "remove", made.name, "--discard"), { status: "removed" });
  assert.ok(isGone(main, made));
});

test("remove takes the worktree and the local branch after opened and create-failed, and leaves origin's", () => {
  for (const reason of [undefined, "create-failed"]) {
    const { main, origin } = setup();
    if (reason !== undefined) {
      answer("no-create", "");
    }
    const made = changed(main);
    const out = proposed(main, made.name);
    assert.deepEqual([out["reason"], out["branch"]], [reason, made.branch]);
    assert.deepEqual(worktreeSh(main, "remove", made.name), { status: "removed" });
    assert.ok(isGone(main, made));
    assert.equal(branches(origin), made.branch);
  }
});

test("remove sees that a commit is on origin in a clone that tracks the default branch alone", () => {
  const { main } = setup();
  git(main, "config", "remote.origin.fetch", "+refs/heads/main:refs/remotes/origin/main");
  const made = changed(main);
  assert.equal(proposed(main, made.name)["status"], "opened");
  assert.deepEqual(worktreeSh(main, "remove", made.name), { status: "removed" });
});

test("remove keeps a worktree with a change until it gets --discard, also one git ignores", () => {
  for (const ignore of ["", ".claude/\n"]) {
    const { main } = setup();
    writeFileSync(join(main, ".gitignore"), ignore);
    git(main, "add", ".gitignore");
    git(main, "commit", "-q", "-m", "ignore");
    git(main, "push", "-q", "origin", "main");
    const made = changed(main);
    const out = worktreeSh(main, "remove", made.name);
    assert.deepEqual([out["status"], out["reason"]], ["stop", "unpushed"]);
    assert.equal(readFileSync(join(made.worktree, SETTINGS_PATH), "utf8"), FULL);
    assert.deepEqual(worktreeSh(main, "remove", made.name, "--discard"), { status: "removed" });
    assert.ok(isGone(main, made));
  }
});

test("propose runs the hooks of the clone, and one that fails leaves the worktree", () => {
  const { main, origin } = setup();
  const hook = join(main, ".git/hooks/pre-commit");
  mkdirSync(dirname(hook), { recursive: true });
  writeFileSync(hook, "#!/bin/sh\necho the tests failed\nexit 1\n", { mode: 0o755 });
  const made = changed(main);
  assert.match(failed(main, "worktree", ...proposeArgs(made.name)), /the tests failed/u);
  assert.equal(readFileSync(join(made.worktree, SETTINGS_PATH), "utf8"), FULL);
  assert.equal(branches(origin), "");
  assert.equal(worktreeSh(main, "remove", made.name)["reason"], "unpushed");
});

test("propose and remove exit 1 on a name that is no propose-* worktree of the clone", () => {
  const { main } = setup();
  const run = join(main, ".claude/worktrees/run-1");
  git(main, "worktree", "add", "-q", "--detach", run);
  written(run, SETTINGS_PATH, FULL);
  mkdirSync(join(main, ".claude/worktrees/propose-plain"));
  const made = created(main);
  const before = git(main, "worktree", "list");
  for (const name of ["run-1", "propose-plain", "propose-gone", `${made.name}/../../..`]) {
    for (const args of [proposeArgs(name), ["remove", name], ["remove", name, "--discard"]]) {
      assert.match(
        failed(main, "worktree", ...args),
        /is no propose-\* worktree of this clone/u,
        args.join(" "),
      );
    }
  }
  assert.equal(git(main, "worktree", "list"), before);
  assert.equal(git(run, "diff", "--cached", "--name-only"), "");
  assert.equal(branches(main), "");
});

test("worktree exits 1 on wrong arguments", () => {
  const { main } = setup();
  const args = proposeArgs("propose-x");
  for (const bad of [
    ["start", "x"],
    ["create"],
    ["proposal"],
    ["remove"],
    ["remove", "propose-x", "--force"],
    args.slice(0, -2),
    [...args, "--draft", "yes"],
  ]) {
    assert.match(failed(main, "worktree", ...bad), /usage: worktree\.sh/u, bad.join(" "));
  }
});

test("a first file, proposed and merged, is read back with no problem and picks its skill", () => {
  const { main, origin } = setup();
  const made = changed(main, `---\n${ENTRY}---\n`);
  const { branch } = proposed(main, made.name);
  git(origin, "update-ref", "refs/heads/main", `refs/heads/${String(branch)}`);
  const { file, skills } = printed(main, "settings", "show", ".");
  assert.equal(file, true);
  const read = parseSettings(`---\n${ENTRY}---\n`).skills;
  assert.deepEqual(skills, read);
  assert.ok("value" in read);
  assert.deepEqual(resolveSkill([], read.value), {
    kind: "skill",
    label: "ex-workflow",
    skill: "annetaan:ex-workflow",
    args: "",
  });
});

test("a proposal that changes runs in a file with all four keys and a body holds that line alone", () => {
  const { main, origin } = setup(FULL);
  const made = changed(main, FULL.replace("runs: 3", "runs: 1"));
  assert.equal(proposed(main, made.name)["status"], "opened");
  const diff = git(origin, "diff", "--unified=0", `main..${made.branch}`);
  assert.deepEqual(
    diff.split("\n").filter((line) => /^[+-](?![+-])/u.test(line)),
    ["-runs: 3", "+runs: 1"],
  );
});
