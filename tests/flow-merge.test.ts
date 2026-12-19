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
  issueFlags,
  lines,
  main,
  read,
  script,
  setup,
  STANDALONE,
  tmp,
  write,
  wt,
} from "./flow-fixtures.ts";

const fake = join(tmp, "fake-merge");
const origin = join(tmp, "origin.git");
const DRIVER_WAIT = "CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS";
const BRANCH = "feat/5";

const mergeEnv = {
  ...Object.fromEntries(
    Object.entries(env).filter(([name]) => name !== DRIVER_WAIT && name !== "HC_TERMINAL_ID"),
  ),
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
  "api repos/o/r/rules/branches/main") echo '[]' ;;
  "api repos/o/r/branches/main") echo '{"protected":false}' ;;
  "api graphql") echo '{"data":{"repository":{"ref":{"branchProtectionRule":null}}}}' ;;
  "pr view")
    if [ "$5" = mergeStateStatus ]; then
      cat '${fake}/pr-view-again'
      exit "$(cat '${fake}/pr-view-again-exit')"
    fi
    cat '${fake}/pr-view' ;;
  "pr checks")
    checks="$(cat '${fake}/checks')"
    if [ "$5" = name ]; then
      if [ "$checks" = later ] && [ ! -e '${fake}/polled' ]; then
        touch '${fake}/polled'
        echo "no checks reported on the '${BRANCH}' branch" >&2
        exit 1
      fi
      echo '[{"name":"test"}]'
    else
      bucket=pass
      [ "$checks" = fail ] && bucket=fail
      echo '[{"name":"test","bucket":"'"$bucket"'","link":"https://example.com/test"}]'
    fi ;;
  "pr ready") ;;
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

writeFileSync(join(bin, "hc"), `#!/usr/bin/env bash\ncat '${fake}/terminal'\n`, { mode: 0o755 });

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

const ready = (checks: string, ...flags: readonly string[]): void => {
  rmSync(fake, { recursive: true, force: true });
  rmSync(origin, { recursive: true, force: true });
  mkdirSync(fake, { recursive: true });
  writeFileSync(join(fake, "gh.log"), "");
  writeFileSync(join(fake, "checks"), `${checks}\n`);
  prView({});
  setup();
  git(tmp, "init", "-q", "--bare", origin);
  git(main, "remote", "add", "origin", origin);
  git(main, "push", "-q", "origin", "HEAD:refs/heads/main");
  git(wt, "switch", "-q", "-c", BRANCH);
  write(
    join(wt, ".github/workflows/test.yml"),
    "on:\n  pull_request:\n  push:\n    branches: [main]\n",
  );
  git(wt, "add", ".github/workflows/test.yml");
  git(wt, "commit", "-q", "-m", "the change");
  git(wt, "push", "-q", "origin", `HEAD:refs/heads/${BRANCH}`);
  begun(...flags);
};

const mergingWith = (more: Readonly<Record<string, string>>, ...extra: readonly string[]) =>
  spawnSync("bash", [script, "merge", wt, "3", ...extra], {
    cwd: main,
    env: { ...mergeEnv, ...more },
    encoding: "utf8",
  });

const merging = (...extra: readonly string[]) => mergingWith({}, ...extra);

const mergedIn = (labels: Readonly<Record<string, string>>) => {
  writeFileSync(
    join(fake, "terminal"),
    `${JSON.stringify({ address: "t3", created_ms: 1, labels })}\n`,
  );
  const result = mergingWith({ HC_TERMINAL_ID: "t3" });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  return JSON.parse(result.stdout);
};

const DRIVEN = { "annetaan.ex-drive": "run", "annetaan.ex-drive.issue": "5" };

const issueIs = (assignees: readonly string[], labels: readonly string[]): void => {
  writeFileSync(
    join(fake, "issue"),
    `${JSON.stringify({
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

const standalone = [...STANDALONE, "--express", "--level", "standard", "--source", "file"];

test("merge: waits for the checks and merges with the first method the repository allows", () => {
  ready("later", ...standalone);
  assert.deepEqual(merged(), { status: "merged", pr: 3, method: "merge" });
  const order = calls().filter(
    (line) => line.startsWith("pr checks") || line.startsWith("pr merge"),
  );
  assert.deepEqual(order, [
    "pr checks 3 --json name",
    "pr checks 3 --json name",
    "pr checks 3 --json name,bucket,link",
    "pr merge 3 --merge",
  ]);
  assert.ok(!wrote("pr ready"), calls().join("\n"));
  assert.ok(!wrote("issue"), calls().join("\n"));
  assert.ok(existsSync(wt), "merge removed the worktree");
  assert.equal(git(wt, "branch", "--show-current").trim(), BRANCH);
});

test("merge: failed checks stop checks-failed and merge nothing", () => {
  ready("fail", ...standalone);
  const out = merged();
  assert.deepEqual([out.status, out.reason, out.pr], ["stop", "checks-failed", 3]);
  assert.match(out.message, /test https:\/\/example\.com\/test/u);
  assert.ok(!wrote("pr merge"), calls().join("\n"));
});

test("merge: a merge refused because the base moved during the checks stops conflict", () => {
  ready("pass", ...standalone);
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
    ready("pass", ...standalone);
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
  ready("pass", ...standalone);
  prView({ isDraft: true });
  const out = merged();
  assert.deepEqual([out.status, out.reason], ["stop", "draft"]);
  assert.ok(!wrote("pr checks") && !wrote("pr ready") && !wrote("pr merge"), calls().join("\n"));
});

test("merge: a pull request whose head is not the run's branch stops not-the-pr", () => {
  for (const fields of [{ headRefName: "feat/other" }, { baseRefName: "develop" }]) {
    ready("pass", ...standalone);
    prView(fields);
    const out = merged();
    assert.deepEqual([out.status, out.reason], ["stop", "not-the-pr"], JSON.stringify(fields));
    assert.ok(!wrote("pr checks") && !wrote("pr merge"), calls().join("\n"));
  }
});

test("merge: a run that is not standalone exits 1", () => {
  ready("pass", ...issueFlags("12", "88"), "--level", "standard", "--source", "file");
  const result = merging();
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /merge needs a run begun with --entry standalone/u);
  assert.deepEqual(calls(), []);
});

test("merge: no run stops no-run, and bad arguments exit 1 before any gh call", () => {
  ready("pass", ...standalone);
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

test("merge: a drive's run whose issue moved stops not-driven before gh pr merge", () => {
  for (const [assignees, labels] of [
    [["rival"], ["driving"]],
    [["me", "rival"], ["driving"]],
    [[], ["driving"]],
    [["me"], []],
    [["me"], ["driving", "doing"]],
  ] as const) {
    ready("later", ...standalone);
    issueIs(assignees, labels);
    const out = mergedIn(DRIVEN);
    const given = JSON.stringify([assignees, labels]);
    assert.deepEqual([out.status, out.reason, out.pr], ["stop", "not-driven", 3], given);
    assert.equal(out.message, "#5 is no longer held by the drive that started this run");
    assert.ok(!wrote("pr merge") && !wrote("pr ready"), calls().join("\n"));
    assert.equal(calls().at(-1), "api repos/o/r/issues/5");
    assert.ok(
      calls().indexOf("pr checks 3 --json name,bucket,link") < calls().indexOf("api user"),
      calls().join("\n"),
    );
  }
});

test("merge: a drive's run whose drive still holds the issue merges", () => {
  ready("pass", ...standalone);
  issueIs(["Me"], ["driving"]);
  assert.deepEqual(mergedIn(DRIVEN), { status: "merged", pr: 3, method: "merge" });
});

test("merge: a run a person started reads no issue and merges", () => {
  const wanted = { status: "merged", pr: 3, method: "merge" };
  ready("pass", ...standalone);
  assert.deepEqual(merged(), wanted);
  assert.ok(!wrote("api user") && !wrote("api repos/o/r/issues"), calls().join("\n"));
  ready("pass", ...standalone);
  assert.deepEqual(mergedIn({}), wanted);
  assert.ok(!wrote("api user") && !wrote("api repos/o/r/issues"), calls().join("\n"));
});
