import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  begun,
  captured,
  env,
  finding,
  flow,
  flowJson,
  git,
  issueFlags,
  levelSh,
  lines,
  main,
  printed,
  read,
  refused,
  roundFile,
  scripts,
  setup,
  STANDALONE,
  tmp,
  write,
  wt,
} from "./flow-fixtures.ts";

const plugin = join(scripts, "..");
const skills = join(plugin, "skills");
const throughDots = `${scripts}/../scripts/flow.sh`;

const PLACEHOLDER =
  /<(skills|plugin|WT|MAIN|branch|WORKDIR|START|head|progress|scope|round|last|k|prev|seat|n|P)>/;

const prompted = (...args: readonly string[]) => {
  const json = JSON.parse(
    printed(
      spawnSync("bash", [throughDots, "prompt", wt, ...args], { cwd: main, env, encoding: "utf8" }),
    ),
  );
  const path: string = json.path;
  assert.equal(json.status, "ok", `prompt ${args.join(" ")}`);
  assert.ok(existsSync(path), `prompt ${args.join(" ")}: no file at ${path}`);
  const text = read(path);
  const logLines = lines(git(wt, "log", "--oneline"));
  const left = lines(text).filter((line) => !logLines.includes(line) && PLACEHOLDER.test(line));
  assert.deepEqual(left, [], `prompt ${args.join(" ")} left a placeholder`);
  assert.ok(
    !lines(text).some((line) => /^(<if |<end>)/.test(line)),
    `prompt ${args.join(" ")} left a block line`,
  );
  const want = `Your working directory must be the worktree \`${wt}\`. Run \`git rev-parse --show-toplevel\` first. When it prints anything else, call \`EnterWorktree(path: "${wt}")\` before anything else, or, when that tool is not available, start every command with \`cd ${wt}\` and keep Edit and Write paths under \`${wt}\`. Never touch \`${main}\`.`;
  assert.equal(lines(text).at(-1), want);
  return { json, path, text };
};

const holds = (text: string, part: string): void => {
  assert.ok(text.includes(part), `lacks: ${part}`);
};

const lacks = (text: string, part: string): void => {
  assert.ok(!text.includes(part), `holds: ${part}`);
};

test("prompt writes each kind's file with the paths, the worktree line, the progress and the issue lines filled, and agent, model, effort and fallback from run.json's level", () => {
  setup();
  git(wt, "checkout", "-q", "-b", "feat");
  const W = begun(...issueFlags("12", "88"), "--level", "high", "--source", "default");
  write(join(wt, "a"), "more\n");
  git(wt, "commit", "-q", "-am", "the first task");
  const logLine = captured(git(wt, "log", "--oneline", "-1"));
  roundFile(
    join(W, "review/task-1-round-1.md"),
    "None.",
    captured(finding("R1.1")),
    "changes-requested",
  );
  const shown = JSON.parse(
    printed(spawnSync("bash", [levelSh, "show", wt, "high"], { cwd: main, env, encoding: "utf8" })),
  );
  type Setting = {
    model: string;
    effort: string;
    fallback: { model: string; effort: string } | null;
  } | null;
  const calls: readonly (readonly [string, string, string, Setting])[] = [
    ["work task-1", "work-task-1", "workflow-worker", shown.agents["workflow-worker"]],
    ["seat task-1 a", "seat-task-1-a", "workflow-reviewer", shown.seats.a],
    ["seat task-1 b", "seat-task-1-b", "workflow-reviewer", shown.seats.b],
    ["again task-1", "again-task-1", "", null],
    ["respond task-1", "respond-task-1", "", null],
    ["commit task-1", "commit-task-1", "workflow-worker", shown.agents["workflow-worker"]],
    ["detail task-2", "detail-task-2", "workflow-design", shown.agents["workflow-design"]],
    ["report", "report", "workflow-worker", shown.agents["workflow-worker"]],
    ["design", "design", "workflow-design", shown.agents["workflow-design"]],
    ["decisions", "decisions", "workflow-reviewer", shown.seats.a],
  ];
  for (const [args, name, agent, setting] of calls) {
    const words = args.split(" ");
    const { json, path, text } = prompted(...words);
    assert.equal(path, `${W}/prompts/${name}.md`);
    lacks(text, "../");
    if (words[0] !== "respond") {
      holds(text, `${skills}/workflow/`);
    }
    const want =
      setting === null
        ? [null, null, null, null]
        : [agent, setting.model, setting.effort, setting.fallback];
    assert.deepEqual([json.agent, json.model, json.effort, json.fallback], want, `prompt ${args}`);
  }
  const prompt = (name: string) => read(join(W, `prompts/${name}.md`));
  for (const name of ["work-task-1", "seat-task-1-a", "report"]) {
    holds(prompt(name), logLine);
  }
  let text = prompt("work-task-1");
  holds(text, `Detail for this task: ${W}/detail/task-1.md`);
  holds(text, "Branch: feat");
  holds(text, "This run comes from issue #12.");
  text = prompt("seat-task-1-b");
  holds(text, `Run a probe with: ${plugin}/scripts/flow.sh run ${wt} b <probe dir>`);
  holds(text, "The design is issue #12. Its checked decisions bind.");
  holds(text, `Adaptations: ${W}/adaptations.md`);
  text = prompt("again-task-1");
  holds(text, `Adaptations: ${W}/adaptations.md`);
  holds(text, "`task-1-round-2-a.md`");
  holds(prompt("respond-task-1"), `The review is ${W}/review/task-1-round-1.md.`);
  holds(
    prompt("respond-task-1"),
    `**After two failed fixes** in \`${plugin}/shared/judgement.md\``,
  );
  text = prompt("commit-task-1");
  holds(text, "`# Issue #12: `");
  holds(text, `Read \`${skills}/workflow/roles/work.md\` first`);
  holds(text, `Follow **Committing** in \`${skills}/workflow/roles/work.md\`.`);
  holds(text, `Plan: ${W}/plan.md`);
  holds(text, `Handover notes: ${W}/notes.md`);
  text = prompt("detail-task-2");
  holds(text, "Task 1 passed review");
  holds(text, `${W}/detail/task-2.md`);
  holds(text, `Read \`${skills}/workflow/roles/design.md\` first`);
  for (const line of [
    `Design: ${W}/design.md`,
    `Plan: ${W}/plan.md`,
    `Existing details: ${W}/detail/`,
    `Handover notes: ${W}/notes.md`,
    `Scratch: ${W}/scratch/design`,
    `Progress:\n${logLine}`,
  ]) {
    holds(text, line);
  }
  holds(text, "or the progress above already holds its commit");
  holds(prompt("report"), "List the adaptations");
  text = prompt("decisions");
  holds(text, "**Judging the decisions**");
  holds(text, `Design: ${W}/design.md`);
  holds(text, `The diff: ${W}/changes.diff`);
  holds(text, `Write: ${W}/decisions.md`);
  text = prompt("design");
  holds(text, "The issue: #12");
  holds(text, "The parent: #88");
  holds(text, "`project.sh 88 --check 12`");
  holds(text, `${plugin}/scripts/project.sh`);
  holds(text, `The format of an issue: ${plugin}/shared/format.md`);
});

test("prompt picks the merge lines for the merge scope, the integration lines for integration, and no issue line outside an issue run", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  let { text } = prompted("work", "merge");
  holds(text, `Design, plan and detail: ${W}/merge.md`);
  holds(text, `Start point START: ${captured(git(wt, "rev-parse", "HEAD"))}`);
  holds(text, "`merge-evidence.md`");
  lacks(text, "Branch:");
  lacks(text, "Design: ");
  lacks(text, "Detail for this task");
  ({ text } = prompted("seat", "merge", "a"));
  holds(text, "MERGE_HEAD");
  holds(text, "The evidence is `merge-evidence.md`.");
  holds(text, "Write your seat file as `merge-round-1-a.md`");
  ({ text } = prompted("commit", "merge"));
  holds(text, "git commit --no-edit");
  lacks(text, "Turn its changes");
  ({ text } = prompted("seat", "integration", "b"));
  holds(text, "This is the integration review.");
  holds(text, "under `## Walk`");
  holds(text, "Write your seat file as `integration-round-1-b.md`");
  lacks(text, "Detail for this task");
  lacks(text, "MERGE_HEAD");
  roundFile(
    join(W, "review/integration-round-1.md"),
    "None.",
    captured(finding("R1.1")),
    "changes-requested",
  );
  ({ text } = prompted("work", "integration"));
  holds(text, "Every task of the plan is committed, and the integration review asked for changes.");
  holds(text, `The review is ${W}/review/integration-round-1.md.`);
  holds(text, "`integration-round-1-reply.md`");
  holds(text, "Branch: none");
  lacks(text, "Detail for this task");
  ({ text } = prompted("commit", "integration"));
  holds(text, "integration review fixes");
  for (const name of readdirSync(join(W, "prompts")).filter((file) => file.endsWith(".md"))) {
    const each = read(join(W, "prompts", name));
    lacks(each, "issue #");
    lacks(each, "Adaptations");
  }
});

test("prompt gives a seat the round 1 wording in round 1 and the restart wording from round 2 on", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  let { text } = prompted("seat", "task-1", "a");
  holds(text, "The evidence is `task-1-evidence.md`.");
  holds(text, "Write your seat file as `task-1-round-1-a.md`");
  lacks(text, "You start in round");
  roundFile(
    join(W, "review/task-1-round-1.md"),
    "None.",
    captured(finding("R1.1")),
    "changes-requested",
  );
  ({ text } = prompted("seat", "task-1", "a"));
  holds(
    text,
    "The reply of the last round is `task-1-round-1-reply.md`, and the round file of the last round is `task-1-round-1.md`.",
  );
  holds(text, "You start in round 2.");
  holds(text, "Write your seat file as `task-1-round-2-a.md`");
  lacks(text, "`task-1-evidence.md`");
  roundFile(
    join(W, "review/integration-round-1.md"),
    "None.",
    captured(finding("R1.1")),
    "changes-requested",
  );
  ({ text } = prompted("seat", "integration", "a"));
  holds(text, "You start in round 2.");
  lacks(text, "## Walk");
});

test("prompt asks the detail for what has to hold without files or steps, and tells an integration seat to diff its last snapshot or, fresh, the start point", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  let { text } = prompted("detail", "task-2");
  holds(text, `write to ${W}/detail/task-2.md what has to hold when task 2`);
  holds(text, "without listing files or steps inside the task");
  lacks(text, "Detail task 2 of");
  ({ text } = prompted("seat", "integration", "a"));
  holds(text, "diffs the snapshot it reviewed last against the tree now");
  holds(text, "`git diff <old snapshot> <new snapshot>`");
  holds(text, "A fresh seat reads `git diff ");
  holds(text, "under `## Walk`");
});

test("prompt tells a fresh worker about uncommitted changes in round 1 of a task, and appends the respond lines to work from round 2 on in every scope", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  const leftOver = "already holds uncommitted changes from an earlier session of this task";
  const gone = "If you did not take part in the earlier rounds, the session that did is gone";
  let { text } = prompted("work", "task-1");
  holds(text, "Implement task 1 of the plan");
  lacks(text, leftOver);
  lacks(text, gone);
  lacks(text, "The review is");
  write(join(wt, "a"), "half done\n");
  ({ text } = prompted("work", "task-1"));
  holds(text, `The working tree of \`${wt}\` ${leftOver}`);
  holds(text, `Keep what fits ${W}/detail/task-1.md and finish what is left.`);
  holds(text, "Write `task-1-evidence.md` under the review files.");
  lacks(text, "The review is");
  for (const scope of ["task-1", "integration", "merge"]) {
    roundFile(
      join(W, `review/${scope}-round-1.md`),
      "None.",
      captured(finding("R1.1")),
      "changes-requested",
    );
    ({ text } = prompted("work", scope));
    holds(text, gone);
    holds(text, `The review is ${W}/review/${scope}-round-1.md.`);
    holds(text, `\`${scope}-round-1-reply.md\``);
    lacks(text, leftOver);
    lacks(text, "Implement task 1 of the plan");
    lacks(text, `Write \`${scope}-evidence.md\``);
    lacks(text, "Resolve the conflicts");
  }
});

test("prompt keeps the text of a placeholder inside a commit subject as it is, and a second call overwrites the file", () => {
  setup();
  begun(...STANDALONE, "--level", "standard", "--source", "default");
  write(join(wt, "a"), "more\n");
  git(wt, "commit", "-q", "-am", "fix <WT> and <k> in the prompt");
  const { path, text } = prompted("work", "task-1");
  holds(text, "fix <WT> and <k> in the prompt");
  writeFileSync(path, "stale\n");
  prompted("work", "task-1");
  assert.equal(read(path), text);
});

test("prompt stops with no-run, and exits 1 on a bad kind, scope, seat or argument count, on detail task-1, on seat b at standard, on design outside an issue run, and on again, respond and work integration before the scope's first round file", () => {
  setup();
  const d = flowJson("prompt", wt, "work", "task-1");
  assert.deepEqual([d.status, d.reason], ["stop", "no-run"]);
  printed(flow("begin", wt, ...STANDALONE, "--level", "standard", "--source", "default"));
  refused("prompt", wt);
  refused("prompt", wt, "bogus", "task-1");
  refused("prompt", wt, "work");
  refused("prompt", wt, "work", "task-1", "a");
  refused("prompt", wt, "report", "task-1");
  refused("prompt", wt, "design", "task-1");
  refused("prompt", wt, "decisions", "task-1");
  refused("prompt", wt, "seat", "task-1");
  refused("prompt", wt, "seat", "task-1", "c");
  refused("prompt", "relative/wt", "work", "task-1");
  refused("prompt", wt, "work", "task-x");
  refused("prompt", wt, "work", "review");
  refused("prompt", wt, "detail", "task-1");
  refused("prompt", wt, "detail", "integration");
  const seatB = flow("prompt", wt, "seat", "task-1", "b");
  assert.equal(seatB.status, 1, seatB.stderr);
  assert.equal(lines(seatB.stderr).at(-1), "flow: level standard runs no seat b");
  refused("prompt", wt, "design");
  refused("prompt", wt, "again", "task-1");
  refused("prompt", wt, "respond", "task-1");
  refused("prompt", wt, "work", "integration");
  const { workdir } = flowJson("status", wt);
  assert.ok(
    !existsSync(join(workdir, "prompts/seat-task-1-b.md")),
    "seat b at standard wrote a prompt",
  );
  assert.ok(!existsSync(join(workdir, "prompts")), "a refused prompt wrote prompts/");
  for (const flags of [
    ["--entry", "sync", "--base", "pj/88", "--parent", "88", "--from", "main", "--tmp", tmp],
    ["--entry", "pr", "--base", "main", "--pr", "7", "--head", "feat/x"],
  ]) {
    setup();
    printed(flow("begin", wt, ...flags, "--level", "standard", "--source", "default"));
    const result = flow("prompt", wt, "design");
    assert.equal(result.status, 1, flags.join(" "));
    assert.equal(lines(result.stderr).at(-1), "flow: design needs a run begun with --entry issue");
  }
});
