import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  begun,
  bin,
  env,
  fakePath,
  git,
  lines,
  main,
  read,
  script,
  setup,
  fromIssueIn,
  tmp,
  write,
  wt,
} from "./flow-fixtures.ts";

const fake = join(tmp, "fake-merge");
const origin = join(tmp, "origin.git");
const DRIVER_WAIT = "CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS";
const BRANCH = "feat/5";

const mergeEnv = {
  ...Object.fromEntries(Object.entries(env).filter(([name]) => name !== DRIVER_WAIT)),
  PATH: fakePath,
  ANNETAAN_POLL_MS: "50",
};

mkdirSync(bin, { recursive: true });
writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
printf '%s\\n' "$*" >> '${fake}/gh.log'
case "$1 $2" in
  "repo view") echo '{"nameWithOwner":"o/r","squashMergeAllowed":false,"mergeCommitAllowed":true,"rebaseMergeAllowed":true}' ;;
  "api repos/o/r/rules/branches/main") cat '${fake}/ruleset' ;;
  "api repos/o/r/branches/main") echo '{"protected":false}' ;;
  "api graphql") echo '{"data":{"repository":{"ref":{"branchProtectionRule":null}}}}' ;;
  "pr view")
    if [ "$5" = mergeStateStatus ]; then
      cat '${fake}/pr-view-again'
      exit "$(cat '${fake}/pr-view-again-exit')"
    fi
    if [ "$5" = state ]; then
      cat '${fake}/pr-state'
      exit "$(cat '${fake}/pr-state-exit')"
    fi
    cat '${fake}/pr-view' ;;
  "pr checks")
    checks="$(cat '${fake}/checks')"
    none() { echo "no checks reported on the '${BRANCH}' branch" >&2; exit 1; }
    row() { echo '[{"name":"test","bucket":"'"$1"'","link":"https://example.com/test"}]'; }
    if [ "$5" = name ]; then
      case "$checks" in
        none) none ;;
        later) [ -e '${fake}/polled' ] || { touch '${fake}/polled'; none; } ;;
      esac
      echo '[{"name":"test"}]'
    else
      case "$checks" in
        none) none ;;
        fail) row fail; exit 1 ;;
        cancel) row cancel; exit 1 ;;
        pending) row pending; exit 8 ;;
        slow) [ -e '${fake}/settled' ] || { touch '${fake}/settled'; row pending; exit 8; } ;;
      esac
      row pass
    fi ;;
  "pr merge")
    if [ -e '${fake}/merge-refused' ]; then
      cat '${fake}/merge-refused' >&2
      exit 1
    fi ;;
  "api user") echo '{"login":"me"}' ;;
  "api repos/o/r/issues/5") cat '${fake}/issue' ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`,
  { mode: 0o755 },
);

const prView = (fields: Readonly<Record<string, unknown>>): void => {
  writeFileSync(
    join(fake, "pr-view"),
    `${JSON.stringify({
      reviewDecision: "",
      mergeStateStatus: "CLEAN",
      isDraft: false,
      headRefName: BRANCH,
      baseRefName: "main",
      state: "OPEN",
      ...fields,
    })}\n`,
  );
};

const prStateNow = (state: string, exit = 0): void => {
  writeFileSync(join(fake, "pr-state"), `${JSON.stringify({ state })}\n`);
  writeFileSync(join(fake, "pr-state-exit"), String(exit));
};

const ON_PR = "on:\n  pull_request:\n  push:\n    branches: [main]\n";
const ON_DEVELOP = "on:\n  pull_request:\n    branches: [develop]\n";
const REQUIRED = '[{"type":"required_status_checks"}]';

type Repo = { readonly workflow: string | null; readonly ruleset: string };

const readyIn = (repo: Repo, checks: string, ...flags: readonly string[]): void => {
  rmSync(fake, { recursive: true, force: true });
  rmSync(origin, { recursive: true, force: true });
  mkdirSync(fake, { recursive: true });
  writeFileSync(join(fake, "gh.log"), "");
  writeFileSync(join(fake, "ruleset"), `${repo.ruleset}\n`);
  writeFileSync(join(fake, "checks"), `${checks}\n`);
  prView({});
  prStateNow("OPEN");
  setup();
  git(tmp, "init", "-q", "--bare", origin);
  git(main, "remote", "add", "origin", origin);
  git(main, "push", "-q", "origin", "HEAD:refs/heads/main");
  git(wt, "switch", "-q", "-c", BRANCH);
  if (repo.workflow !== null) {
    write(join(wt, ".github/workflows/test.yml"), repo.workflow);
    git(wt, "add", ".github/workflows/test.yml");
  }
  git(wt, "commit", "-q", "--allow-empty", "-m", "the change");
  git(wt, "push", "-q", "origin", `HEAD:refs/heads/${BRANCH}`);
  begun(...flags);
};

const ready = (checks: string, ...flags: readonly string[]): void => {
  readyIn({ workflow: ON_PR, ruleset: "[]" }, checks, ...flags);
};

const mergingWith = (more: Readonly<Record<string, string>>, ...extra: readonly string[]) =>
  spawnSync("bash", [script, "merge", wt, "3", ...extra], {
    cwd: main,
    env: { ...mergeEnv, ...more },
    encoding: "utf8",
  });

const merging = (...extra: readonly string[]) => mergingWith({}, ...extra);

const issueIs = (
  assignees: readonly string[],
  labels: readonly string[],
  state: "open" | "closed" = "open",
): void => {
  writeFileSync(
    join(fake, "issue"),
    `${JSON.stringify({
      state,
      assignees: assignees.map((login) => ({ login })),
      labels: labels.map((name) => ({ name })),
    })}\n`,
  );
};

const merged = (...extra: readonly string[]) => {
  const result = merging(...extra);
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  return JSON.parse(result.stdout);
};

const calls = (): readonly string[] => lines(read(join(fake, "gh.log")));

const wrote = (prefix: string): boolean => calls().some((line) => line.startsWith(prefix));

const mergeRefused = (viewAgain: string, exit = 0): void => {
  writeFileSync(join(fake, "merge-refused"), "GraphQL: Base branch was modified\n");
  writeFileSync(join(fake, "pr-view-again"), viewAgain);
  writeFileSync(join(fake, "pr-view-again-exit"), String(exit));
};

const polls = (): number => calls().filter((line) => line === "pr checks 3 --json name").length;

const settles = (): number =>
  calls().filter((line) => line === "pr checks 3 --json name,bucket,link").length;

const PR_RUN =
  "--entry pr --base main --pr 7 --head feat/x --mode normal --level standard --source file".split(
    " ",
  );

const leveled = ["--level", "standard", "--source", "file"] as const;
const fromIssue = [...fromIssueIn("auto"), ...leveled];
const driven = [...fromIssueIn("driven"), ...leveled];

test("merge: waits for the checks and merges with the first method the repository allows", () => {
  ready("later", ...fromIssue);
  assert.deepEqual(merged(), { status: "ok", pr: 3, method: "merge" });
  const order = calls().filter(
    (line) => line.startsWith("pr checks") || line.startsWith("pr merge"),
  );
  assert.deepEqual(order, [
    "pr checks 3 --json name",
    "pr checks 3 --json name",
    "pr checks 3 --json name,bucket,link",
    "pr merge 3 --merge",
  ]);
  assert.ok(!wrote("issue"), calls().join("\n"));
  assert.ok(existsSync(wt), "merge removed the worktree");
  assert.equal(git(wt, "branch", "--show-current").trim(), BRANCH);
});

test("merge: failed checks stop checks-failed and merge nothing", () => {
  ready("fail", ...fromIssue);
  const out = merged();
  assert.deepEqual([out.status, out.reason, out.pr], ["stop", "checks-failed", 3]);
  assert.match(out.message, /test https:\/\/example\.com\/test/u);
  assert.ok(!wrote("pr merge"), calls().join("\n"));
});

test("merge: a failing check the base branch does not require stops checks-failed", () => {
  ready("fail", ...fromIssue);
  assert.equal(merged().reason, "checks-failed");
  assert.ok(wrote("api repos/o/r/rules/branches/main"), calls().join("\n"));
  assert.ok(!calls().some((line) => line.includes("--required")), calls().join("\n"));
  assert.ok(!wrote("pr merge"), calls().join("\n"));
});

test("merge: does not poll when the pull_request workflow names only other branches", () => {
  readyIn({ workflow: ON_DEVELOP, ruleset: "[]" }, "pass", ...fromIssue);
  assert.equal(merged().status, "ok");
  assert.deepEqual([polls(), settles()], [0, 1], calls().join("\n"));
});

test("merge: merges with no workflow and no check, without polling", () => {
  readyIn({ workflow: null, ruleset: "[]" }, "none", ...fromIssue);
  assert.equal(merged().status, "ok");
  assert.deepEqual([polls(), settles()], [0, 1], calls().join("\n"));
});

test("merge: a check still pending past --ceiling stops checks-timeout", () => {
  ready("pending", ...fromIssue);
  const out = merged("--ceiling", "1");
  assert.deepEqual([out.status, out.reason], ["stop", "checks-timeout"]);
  assert.match(out.message, /test https:\/\/example\.com\/test/u);
  assert.ok(!wrote("pr merge"), calls().join("\n"));
});

test("merge: the driver's background wait caps the ceiling", () => {
  ready("pending", ...fromIssue);
  const began = performance.now();
  const result = mergingWith({ [DRIVER_WAIT]: String(5 * 60 * 1000 + 1000) });
  assert.equal(result.status, 0, result.stderr);
  const out = JSON.parse(result.stdout);
  assert.deepEqual([out.status, out.reason], ["stop", "checks-timeout"]);
  assert.ok(performance.now() - began < 30_000, `took ${performance.now() - began} ms`);
  assert.ok(!wrote("pr merge"), calls().join("\n"));
});

test("merge: merges once a pending check passes", () => {
  ready("slow", ...fromIssue);
  assert.equal(merged("--ceiling", "30").status, "ok");
  assert.equal(settles(), 2, calls().join("\n"));
});

test("merge: a cancelled check stops checks-failed", () => {
  ready("cancel", ...fromIssue);
  const out = merged();
  assert.deepEqual([out.status, out.reason], ["stop", "checks-failed"]);
  assert.match(out.message, /test https:\/\/example\.com\/test/u);
  assert.ok(!wrote("pr merge"), calls().join("\n"));
});

test("merge: goes on when a pull_request workflow registers nothing within --wait", () => {
  ready("none", ...fromIssue);
  assert.equal(merged("--wait", "1").status, "ok");
  assert.ok(polls() > 1, calls().join("\n"));
});

test("merge: a base that requires a check with none registered stops no-checks", () => {
  readyIn({ workflow: null, ruleset: REQUIRED }, "none", ...fromIssue);
  const out = merged("--wait", "1");
  assert.deepEqual([out.status, out.reason], ["stop", "no-checks"]);
  assert.ok(!wrote("pr merge"), calls().join("\n"));
});

test("merge: a merge refused because the base moved during the checks stops conflict", () => {
  ready("pass", ...fromIssue);
  mergeRefused('{"mergeStateStatus":"DIRTY"}\n');
  assert.deepEqual(merged(), {
    status: "stop",
    reason: "conflict",
    message: "#3 conflicts with main",
    pr: 3,
  });
  assert.deepEqual(calls().slice(-2), ["pr merge 3 --merge", "pr view 3 --json mergeStateStatus"]);
});

test("merge: a merge refused for any other reason stops merge-failed with what gh pr merge said", () => {
  for (const [viewAgain, exit] of [
    ['{"mergeStateStatus":"BLOCKED"}\n', 0],
    ['{"mergeStateStatus":"UNKNOWN"}\n', 0],
    ['{"mergeStateStatus":"DIRTY"}\n', 1],
    ["not json\n", 0],
  ] as const) {
    ready("pass", ...fromIssue);
    mergeRefused(viewAgain, exit);
    assert.deepEqual(
      merged(),
      {
        status: "stop",
        reason: "merge-failed",
        message: "cannot merge #3: GraphQL: Base branch was modified",
        pr: 3,
      },
      `${viewAgain} exit ${exit}`,
    );
  }
});

test("merge: a draft stops draft", () => {
  ready("pass", ...fromIssue);
  prView({ isDraft: true });
  const out = merged();
  assert.deepEqual([out.status, out.reason], ["stop", "draft"]);
  assert.ok(!wrote("pr checks") && !wrote("pr merge"), calls().join("\n"));
});

test("merge: a pull request whose head is not the run's branch stops not-the-pr", () => {
  for (const fields of [{ headRefName: "feat/other" }, { baseRefName: "develop" }]) {
    ready("pass", ...fromIssue);
    prView(fields);
    const out = merged();
    assert.deepEqual([out.status, out.reason], ["stop", "not-the-pr"], JSON.stringify(fields));
    assert.ok(!wrote("pr checks") && !wrote("pr merge"), calls().join("\n"));
  }
});

test("merge: a run from a pull request exits 1", () => {
  ready("pass", ...PR_RUN);
  const result = merging();
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /merge needs a run begun with --entry issue/u);
  assert.deepEqual(calls(), []);
});

test("merge: no run stops no-run, and bad arguments exit 1 before any gh call", () => {
  ready("pass", ...fromIssue);
  for (const extra of [
    ["--wait"],
    ["--wait", "x"],
    ["--wait", "1", "--wait", "2"],
    ["--other", "1"],
  ]) {
    assert.equal(merging(...extra).status, 1, extra.join(" "));
  }
  for (const pr of ["0", "abc"]) {
    const result = spawnSync("bash", [script, "merge", wt, pr], { cwd: main, env: mergeEnv });
    assert.equal(result.status, 1, pr);
  }
  assert.deepEqual(calls(), []);
  rmSync(join(wt, "work-reports"), { recursive: true, force: true });
  const out = merged();
  assert.deepEqual([out.status, out.reason], ["stop", "no-run"]);
});

test("merge: a run that began without auto stops not-auto before any gh call", () => {
  for (const mode of ["normal", "ask"]) {
    ready("pass", ...fromIssueIn(mode), ...leveled);
    assert.deepEqual(merged(), {
      status: "stop",
      reason: "not-auto",
      message: "the run began without auto, so #3 is not merged",
      pr: 3,
    });
    assert.deepEqual(calls(), [], mode);
  }
});

test("merge: a run in mode driven whose issue moved stops not-driven before gh pr merge", () => {
  for (const [assignees, labels] of [
    [["rival"], ["driving"]],
    [["me", "rival"], ["driving"]],
    [[], ["driving"]],
    [["me"], []],
    [["me"], ["driving", "doing"]],
  ] as const) {
    ready("later", ...driven);
    issueIs(assignees, labels);
    const out = merged();
    const given = JSON.stringify([assignees, labels]);
    assert.deepEqual([out.status, out.reason, out.pr], ["stop", "not-driven", 3], given);
    assert.equal(
      out.message,
      "#5 is no longer held by the drive that started this run; #3 stays open, and a person who took the run over merges it",
    );
    assert.ok(!wrote("pr merge"), calls().join("\n"));
    assert.equal(calls().at(-1), "api repos/o/r/issues/5");
    assert.ok(
      calls().indexOf("pr checks 3 --json name,bucket,link") < calls().indexOf("api user"),
      calls().join("\n"),
    );
  }
});

test("merge: a run in mode driven whose drive still holds the issue merges", () => {
  ready("pass", ...driven);
  issueIs(["Me"], ["driving"]);
  assert.deepEqual(merged(), { status: "ok", pr: 3, method: "merge" });
});

const ISSUE_CLOSED = {
  status: "stop",
  reason: "closed",
  message: "#5 is closed, so this run merges nothing; #3 stays as it is",
  pr: 3,
};

test("merge: a run in mode driven whose issue is closed stops closed before gh pr merge", () => {
  for (const [assignees, labels] of [
    [["me"], ["driving"]],
    [["rival"], ["driving"]],
    [[], []],
  ] as const) {
    ready("later", ...driven);
    issueIs(assignees, labels, "closed");
    assert.deepEqual(merged(), ISSUE_CLOSED, JSON.stringify([assignees, labels]));
    assert.ok(!wrote("pr merge"), calls().join("\n"));
    assert.ok(
      calls().indexOf("pr checks 3 --json name,bucket,link") < calls().indexOf("api user"),
      calls().join("\n"),
    );
  }
});

test("merge: a closed issue stops closed when the pull request cannot be read again", () => {
  ready("pass", ...driven);
  issueIs(["me"], ["driving"], "closed");
  prStateNow("MERGED", 1);
  assert.deepEqual(merged(), ISSUE_CLOSED);
  assert.ok(!wrote("pr merge"), calls().join("\n"));
});

test("merge: an issue closed after a conflict stops the second try closed", () => {
  ready("pass", ...driven);
  issueIs(["me"], ["driving"]);
  mergeRefused('{"mergeStateStatus":"DIRTY"}\n');
  assert.equal(merged().reason, "conflict");
  rmSync(join(fake, "merge-refused"));
  issueIs(["me"], ["driving"], "closed");
  assert.deepEqual(merged(), ISSUE_CLOSED);
  assert.equal(calls().filter((line) => line.startsWith("pr merge")).length, 1);
});

test("merge: a run in mode driven whose pull request a person merged during the checks ends ok", () => {
  ready("pass", ...driven);
  issueIs(["me"], ["driving"], "closed");
  prStateNow("MERGED");
  assert.deepEqual(merged(), { status: "ok", pr: 3, method: "merge" });
});

test("merge: a run a person started reads no issue and merges", () => {
  const wanted = { status: "ok", pr: 3, method: "merge" };
  ready("pass", ...fromIssue);
  assert.deepEqual(merged(), wanted);
  assert.ok(!wrote("api user") && !wrote("api repos/o/r/issues"), calls().join("\n"));
});
