import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  begun,
  captured,
  dirty,
  env,
  evidenceFile,
  finding,
  flow,
  flowJson,
  git,
  isDir,
  issueFlags,
  levelSh,
  lines,
  main,
  mergeInProgress,
  planned,
  printed,
  read,
  refused,
  roundFile,
  scripts,
  seatFile,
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
  evidenceFile(join(W, "review/task-1-evidence.md"));
  const shown = JSON.parse(
    printed(spawnSync("bash", [levelSh, "show", wt, "high"], { cwd: main, env, encoding: "utf8" })),
  );
  const seated = flowJson("seats", wt, "task-1");
  assert.deepEqual(
    seated.prompts.map((one: Record<string, unknown>) => [
      one["seat"],
      one["kind"],
      one["path"],
      one["agent"],
      one["model"],
      one["effort"],
      one["fallback"],
    ]),
    ["a", "b"].map((seat) => [
      seat,
      "seat",
      `${W}/prompts/seat-task-1-${seat}.md`,
      "workflow-reviewer",
      shown.seats[seat].model,
      shown.seats[seat].effort,
      shown.seats[seat].fallback,
    ]),
  );
  git(wt, "commit", "-q", "-am", "the first commit");
  const logLine = captured(git(wt, "log", "--oneline", "-1"));
  roundFile(
    join(W, "review/task-1-round-1.md"),
    "None.",
    captured(finding("R1.1")),
    "changes-requested",
  );
  type Setting = {
    model: string;
    effort: string;
    fallback: { model: string; effort: string } | null;
  } | null;
  const calls: readonly (readonly [string, string, string, Setting])[] = [
    ["work task-1", "work-task-1", "workflow-worker", shown.agents["workflow-worker"]],
    ["again task-1", "again-task-1", "", null],
    ["respond task-1", "respond-task-1", "", null],
    ["commit task-1", "commit-task-1", "workflow-worker", shown.agents["workflow-worker"]],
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
    assert.equal(json.tree === undefined, words[0] !== "design", `prompt ${args}`);
  }
  const prompt = (name: string) => read(join(W, `prompts/${name}.md`));
  for (const name of ["work-task-1", "report"]) {
    holds(prompt(name), logLine);
  }
  assert.ok(isDir(join(W, "scratch/work")), "prompt work made no scratch/work");
  let text = prompt("work-task-1");
  holds(text, `Design: ${W}/design.md`);
  holds(text, `Handover notes: ${W}/notes.md`);
  holds(text, "Branch: feat");
  holds(text, "This run comes from issue #12.");
  holds(text, `Plan: ${W}/plan.md`);
  holds(text, `Task 1 of the plan in ${W}/plan.md is under review.`);
  lacks(text, "detail/");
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
  holds(text, `Handover notes: ${W}/notes.md`);
  holds(text, "notes for the next issue, five lines at most");
  holds(text, "Turn it into **one commit**");
  lacks(text, "or into several");
  lacks(text, "The subject is the name of task 1");
  lacks(text, "Plan:");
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

test("prompt picks the merge lines for the merge scope, the work lines for work, the request's issue for a standalone work seat alone, and no handover notes outside an issue run", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  let { text } = prompted("work", "merge");
  holds(text, `Design: ${W}/merge.md`);
  holds(text, `Start point START: ${captured(git(wt, "rev-parse", "HEAD"))}`);
  holds(text, "`merge-evidence.md`");
  lacks(text, "Branch:");
  lacks(text, `Design: ${W}/design.md`);
  ({ text } = prompted("commit", "merge"));
  holds(text, "git commit --no-edit");
  lacks(text, "The change passed review");
  write(join(wt, "a"), "changed\n");
  evidenceFile(join(W, "review/task-1-evidence.md"));
  printed(flow("seats", wt, "task-1"));
  text = read(join(W, "prompts/seat-task-1-b.md"));
  holds(text, `Design: ${W}/design.md`);
  holds(text, `Under review: task 1 of the plan in ${W}/plan.md.`);
  holds(text, `Plan: ${W}/plan.md`);
  holds(text, "Write your seat file as `task-1-round-1-b.md`");
  holds(
    text,
    "The request is issue #5. Read it with `gh issue view 5 --json title,body,comments`.",
  );
  lacks(text, "MERGE_HEAD");
  ({ text } = prompted("work", "task-1"));
  holds(text, "Branch: none");
  ({ text } = prompted("commit", "task-1"));
  holds(text, `Task 1 of the plan in ${W}/plan.md passed review.`);
  holds(text, `The subject is the name of task 1 in ${W}/plan.md.`);
  mergeInProgress();
  evidenceFile(join(W, "review/merge-evidence.md"));
  printed(flow("seats", wt, "merge"));
  text = read(join(W, "prompts/seat-merge-a.md"));
  holds(text, "MERGE_HEAD");
  holds(text, "The evidence is `merge-evidence.md`.");
  holds(text, "Write your seat file as `merge-round-1-a.md`");
  lacks(text, `Design: ${W}/design.md`);
  lacks(text, "issue #");
  for (const name of readdirSync(join(W, "prompts")).filter((file) => file.endsWith(".md"))) {
    const each = read(join(W, "prompts", name));
    if (!name.startsWith("seat-task-1-")) {
      lacks(each, "issue #");
    }
    lacks(each, "Adaptations");
    lacks(each, "Handover notes");
    lacks(each, "notes for the next issue");
  }
});

test("prompt design on a standalone run names the request's issue, the work directory and the scratch directory, and none of an issue run's lines", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  assert.deepEqual(prompted("design").json.tree, []);
  dirty();
  const { json, path, text } = prompted("design");
  assert.equal(path, `${W}/prompts/design.md`);
  assert.equal(json.agent, "workflow-design");
  assert.deepEqual(json.tree, lines(git(wt, "status", "--porcelain")));
  assert.equal(json.tree.length, 3);
  assert.ok(isDir(join(W, "scratch/design")), "prompt design made no scratch/design");
  holds(
    text,
    `Read \`${skills}/workflow/roles/design.md\` first and follow the role it describes.\n`,
  );
  holds(
    text,
    "The request is issue #5. Read it with `gh issue view 5 --json title,body,labels,comments`.",
  );
  holds(text, `Work directory: ${W}\n`);
  holds(text, `Scratch: ${W}/scratch/design`);
  lacks(text, "Detailing an issue");
  lacks(text, "The parent:");
  lacks(text, "Handover notes");
  lacks(text, "project.sh");
});

const EXPRESS_LINE = "Express: this run asks the user only a question that cannot be taken back.";

test("prompt: design of an express run carries the Express line", () => {
  setup();
  const W = begun(...STANDALONE, "--express", "--level", "high", "--source", "default");
  const { text } = prompted("design");
  holds(text, `${EXPRESS_LINE}\n\nWork directory: ${W}\n`);
});

const EXPRESS_ISSUE_LINE = "Express: nobody reviews this issue's pull request before it merges.";

test("prompt: design of an express issue run says that nobody reviews its pull request, and of an ordinary one holds no Express line", () => {
  setup();
  const W = begun(...issueFlags("12", "88"), "--express", "--level", "high", "--source", "default");
  const { text } = prompted("design");
  holds(text, `Handover notes: ${W}/notes.md\n\n${EXPRESS_ISSUE_LINE}\n\nScratch:`);
  lacks(text, EXPRESS_LINE);
  setup();
  begun(...issueFlags("12", "88"), "--level", "high", "--source", "default");
  lacks(prompted("design").text, "Express:");
});

test("prompt: design of an ordinary run carries no Express line", () => {
  setup();
  begun(...STANDALONE, "--level", "high", "--source", "default");
  lacks(prompted("design").text, "Express:");
  lacks(prompted("decisions").text, "Express:");
  holds(
    prompted("decisions").text,
    "Answered by the run: the open questions whose Answered: line ends in (by model)",
  );
});

const ASK_DESIGN =
  "Decisions: ask. No question counts as one that can be taken back, and a fork in technology, infrastructure, database or delivery that the request and the code leave open is an open question too.";

const ASK_SEAT =
  "Decisions: ask. Raise each decision the change makes that the design does not settle, as **Decisions to approve** in";

const ASK_REPORT = "Give the approved decisions a heading of their own, `## Approved decisions`";

const askFlags = [...STANDALONE.slice(0, -2), "--decisions", "ask"] as const;

test("prompt: design of a decisions ask run carries the Decisions: ask line", () => {
  setup();
  const W = begun(...askFlags, "--level", "high", "--source", "default");
  holds(prompted("design").text, `${ASK_DESIGN}\n\nWork directory: ${W}\n`);
  setup();
  const I = begun(
    ...issueFlags("12", "88").slice(0, -2),
    "--decisions",
    "ask",
    "--level",
    "high",
    "--source",
    "default",
  );
  holds(prompted("design").text, `Handover notes: ${I}/notes.md\n\n${ASK_DESIGN}\n\nScratch:`);
});

test("prompt: a seat prompt of a decisions ask run carries the Decisions: ask line", () => {
  setup();
  const W = begun(...askFlags, "--level", "high", "--source", "default");
  write(join(wt, "a"), "changed\n");
  evidenceFile(join(W, "review/task-1-evidence.md"));
  printed(flow("seats", wt, "task-1"));
  for (const seat of ["a", "b"]) {
    holds(read(join(W, `prompts/seat-task-1-${seat}.md`)), ASK_SEAT);
  }
});

test("prompt: decisions on a decisions ask run exits 1", () => {
  setup();
  const W = begun(...askFlags, "--level", "high", "--source", "default");
  const result = flow("prompt", wt, "decisions");
  assert.equal(result.status, 1);
  assert.equal(
    lines(result.stderr).at(-1),
    "flow: decisions needs a run begun with --decisions issue or pr",
  );
  assert.ok(!existsSync(join(W, "prompts/decisions.md")), "a refused prompt wrote its file");
});

test("prompt: the report prompt of a decisions ask run asks for ## Approved decisions", () => {
  setup();
  begun(...askFlags, "--level", "high", "--source", "default");
  holds(prompted("report").text, ASK_REPORT);
});

test("prompt: no prompt of a decisions issue or pr run carries Decisions: ask, and prompt decisions writes its file", () => {
  for (const decisions of ["issue", "pr"]) {
    setup();
    const W = begun(
      ...STANDALONE.slice(0, -2),
      "--decisions",
      decisions,
      "--level",
      "high",
      "--source",
      "default",
    );
    for (const kind of ["design", "report", "decisions"]) {
      lacks(prompted(kind).text, "Decisions: ask");
      lacks(prompted(kind).text, "## Approved decisions");
    }
    assert.ok(existsSync(join(W, "prompts/decisions.md")), decisions);
    write(join(wt, "a"), "changed\n");
    evidenceFile(join(W, "review/task-1-evidence.md"));
    printed(flow("seats", wt, "task-1"));
    lacks(read(join(W, "prompts/seat-task-1-a.md")), "Decisions: ask");
  }
});

test("prompt: commit and report carry the capped paragraphs when not-approved.md exists, also in round 1", () => {
  setup();
  const W = begun(...STANDALONE, "--express", "--level", "high", "--source", "default");
  const capped = `Task 1 of the plan in ${W}/plan.md did not pass review: the run left review without approve, and ${W}/not-approved.md lists what it left open and the tasks it did not start.`;
  const notApproved = `Open the work report with a heading \`## Not approved\` that copies ${W}/not-approved.md as it is`;
  holds(prompted("commit", "task-1").text, `Task 1 of the plan in ${W}/plan.md passed review.`);
  lacks(prompted("commit", "task-1").text, capped);
  lacks(prompted("report").text, notApproved);
  write(join(W, "not-approved.md"), "- No seat reported in round 1.\n");
  const commit = prompted("commit", "task-1").text;
  holds(commit, capped);
  lacks(commit, "passed review.");
  holds(prompted("report").text, notApproved);
  roundFile(join(W, "review", "task-1-round-1.md"), "None.", "None.", "changes-requested");
  holds(prompted("commit", "task-1").text, capped);
  const merge = prompted("commit", "merge").text;
  lacks(merge, capped);
  holds(merge, "The merge passed review.");
});

test("prompt design-review on a standalone run names its role, the request's issue to read before the design, the design and the work directory, for workflow-design-reviewer at the run's level", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  const shown = JSON.parse(
    printed(spawnSync("bash", [levelSh, "show", wt, "high"], { cwd: main, env, encoding: "utf8" })),
  );
  const reviewer = shown.agents["workflow-design-reviewer"];
  write(join(wt, "b"), "new\n");
  const { json, path, text } = prompted("design-review");
  assert.deepEqual(json.tree, ["?? b"]);
  assert.ok(!isDir(join(W, "scratch")), "prompt design-review made a scratch directory");
  assert.equal(path, `${W}/prompts/design-review.md`);
  assert.deepEqual(
    [json.agent, json.model, json.effort, json.fallback],
    ["workflow-design-reviewer", reviewer.model, reviewer.effort, reviewer.fallback],
  );
  holds(
    text,
    `Read \`${skills}/workflow/roles/design-review.md\` first and follow the role it describes.\n`,
  );
  holds(
    text,
    "The request is issue #5. Read it with `gh issue view 5 --json title,body,comments` before you open the design.",
  );
  holds(
    text,
    `Design: ${W}/design.md\nPlan: ${W}/plan.md\nDetail of the first task: ${W}/detail/task-1.md\n`,
  );
  holds(text, `Work directory: ${W}\n`);
  lacks(text, "Scratch:");
  lacks(text, "The parent:");
});

test("a standalone run records design, then design-review from its prompt to the work prompt, in run.json", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "standard", "--source", "default");
  prompted("design");
  printed(flow("design-session", wt, "claude"));
  prompted("design-review");
  prompted("work", "task-1");
  const { phases } = JSON.parse(read(join(W, "run.json"))) as {
    readonly phases: readonly { phase: string; start: string; end: string | null }[];
  };
  assert.deepEqual(
    phases.map(({ phase, end }) => [phase, end === null ? "open" : "closed"]),
    [
      ["design", "closed"],
      ["design-review", "closed"],
      ["task-1", "open"],
    ],
  );
  const [design, review, work] = phases;
  assert.ok(design !== undefined && review !== undefined && work !== undefined);
  assert.ok((design.end ?? "") <= review.start, JSON.stringify(phases));
  assert.equal(review.end, work.start);
});

test("prompt design-review exits 1 with nothing written on a run that is not standalone", () => {
  for (const flags of [
    [...issueFlags("12", "88")],
    ["--entry", "sync", "--base", "pj/88", "--parent", "88", "--from", "main", "--tmp", tmp],
    ["--entry", "pr", "--base", "main", "--pr", "7", "--head", "feat/x"],
  ]) {
    setup();
    printed(flow("begin", wt, ...flags, "--level", "standard", "--source", "default"));
    const result = flow("prompt", wt, "design-review");
    assert.equal(result.status, 1, flags.join(" "));
    assert.equal(
      lines(result.stderr).at(-1),
      "flow: design-review needs a run begun with --entry standalone",
    );
    assert.ok(!existsSync(join(flowJson("status", wt).workdir, "prompts")), flags.join(" "));
  }
  setup();
  printed(flow("begin", wt, ...STANDALONE, "--level", "standard", "--source", "default"));
  refused("prompt", wt, "design-review", "work");
});

test("seats gives a seat the round 1 wording in round 1 and the restart wording from round 2 on", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  const seatA = (scope: string): string => {
    printed(flow("seats", wt, scope));
    return read(join(W, `prompts/seat-${scope}-a.md`));
  };
  write(join(wt, "a"), "changed\n");
  evidenceFile(join(W, "review/task-1-evidence.md"));
  let text = seatA("task-1");
  holds(text, "The evidence is `task-1-evidence.md`.");
  holds(text, "Write your seat file as `task-1-round-1-a.md`");
  lacks(text, "You start in round");
  roundFile(
    join(W, "review/task-1-round-1.md"),
    "None.",
    captured(finding("R1.1")),
    "changes-requested",
  );
  text = seatA("task-1");
  holds(
    text,
    "The reply of the last round is `task-1-round-1-reply.md`, and the round file of the last round is `task-1-round-1.md`.",
  );
  holds(text, "You start in round 2.");
  holds(text, "Write your seat file as `task-1-round-2-a.md`");
  lacks(text, "`task-1-evidence.md`");
  mergeInProgress();
  roundFile(
    join(W, "review/merge-round-1.md"),
    "None.",
    captured(finding("R1.1")),
    "changes-requested",
  );
  text = seatA("merge");
  holds(text, "You start in round 2.");
  holds(text, "Write your seat file as `merge-round-2-a.md`");
  lacks(text, "## Walk");
});

test("prompt tells a fresh worker about uncommitted changes in round 1 of a task, and appends the respond lines to work from round 2 on in every scope", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  const leftOver = "already holds uncommitted changes from an earlier session of this task";
  const gone = "If you did not take part in the earlier rounds, the session that did is gone";
  const implement = `Implement task 1 of the plan in ${W}/plan.md.`;
  let { text } = prompted("work", "task-1");
  holds(text, implement);
  lacks(text, leftOver);
  lacks(text, gone);
  lacks(text, "The review is");
  write(join(wt, "a"), "half done\n");
  ({ text } = prompted("work", "task-1"));
  holds(text, `The working tree of \`${wt}\` ${leftOver}`);
  holds(text, "Keep what fits task 1 and finish what is left.");
  holds(text, "Write `task-1-evidence.md` under the review files.");
  lacks(text, "The review is");
  for (const scope of ["task-1", "merge"]) {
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
    lacks(text, implement);
    lacks(text, `Write \`${scope}-evidence.md\``);
    lacks(text, "Resolve the conflicts");
  }
});

test("detail prompt of task-2 names the design, the plan and the details, asks for detail/task-2.md for workflow-design, opens no phase, and detail task-1 exits 1", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  planned(W, "Add the reader", "Use the reader", "Drop the old path");
  const before = JSON.parse(read(join(W, "run.json"))).phases;
  const shown = JSON.parse(
    printed(spawnSync("bash", [levelSh, "show", wt, "high"], { cwd: main, env, encoding: "utf8" })),
  );
  const { json, path, text } = prompted("detail", "task-2");
  assert.equal(path, `${W}/prompts/detail-task-2.md`);
  const designer = shown.agents["workflow-design"];
  assert.deepEqual(
    [json.agent, json.model, json.effort, json.fallback],
    ["workflow-design", designer.model, designer.effort, designer.fallback],
  );
  holds(text, `Read \`${skills}/workflow/roles/design.md\` first`);
  holds(text, "**Detailing a task**");
  holds(text, `Design: ${W}/design.md\nPlan: ${W}/plan.md\nExisting details: ${W}/detail/\n`);
  holds(text, "Task 1 passed review.");
  holds(text, `write ${W}/detail/task-2.md for task 2 of ${W}/plan.md.`);
  holds(text, "write no detail file and say which boundary and why");
  assert.ok(isDir(join(W, "scratch/design")), "prompt detail made no scratch/design");
  assert.deepEqual(JSON.parse(read(join(W, "run.json"))).phases, before);
  const one = flow("prompt", wt, "detail", "task-1");
  assert.equal(one.status, 1);
  assert.equal(lines(one.stderr).at(-1), "flow: detail needs task-<k> with k of 2 or more: task-1");
  refused("prompt", wt, "detail");
  refused("prompt", wt, "detail", "merge");
});

test("prompt work of task-2 names the plan, detail/task-2.md and task-2-evidence.md, and only the last task asks for the whole design's criteria", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "standard", "--source", "default");
  planned(W, "Add the reader", "Use the reader", "Drop the old path");
  write(join(W, "detail/task-2.md"), "## Acceptance criteria\n");
  let { text } = prompted("work", "task-2");
  holds(text, `Plan: ${W}/plan.md\nDetail for this task: ${W}/detail/task-2.md\n`);
  holds(text, `Implement task 2 of the plan in ${W}/plan.md.`);
  holds(text, "Write `task-2-evidence.md` under the review files.");
  lacks(text, "This is the last task of the plan");
  ({ text } = prompted("work", "task-3"));
  holds(text, "Write `task-3-evidence.md` under the review files.");
  holds(text, "This is the last task of the plan");
  lacks(text, "Detail for this task:");
  write(join(wt, "a"), "changed\n");
  evidenceFile(join(W, "review/task-2-evidence.md"));
  git(wt, "commit", "-q", "-m", "Add the reader", "--allow-empty");
  printed(flow("seats", wt, "task-2"));
  text = read(join(W, "prompts/seat-task-2-a.md"));
  holds(text, `Detail for this task: ${W}/detail/task-2.md`);
  holds(text, `Under review: task 2 of the plan in ${W}/plan.md.`);
  holds(text, "The evidence is `task-2-evidence.md`.");
  holds(text, "Write your seat file as `task-2-round-1-a.md`");
  lacks(text, "This is the last task of the plan");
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

test("prompt stops with no-run, and exits 1 on a bad kind, scope, seat or argument count, on detail of task-1 or of no scope, on the old work scope, task-0 or an integration scope, on seat b at standard, on design in a pr or a sync run, and on again and respond before the scope's first round file", () => {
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
  refused("prompt", wt, "seat", "task-1", "a");
  refused("prompt", wt, "seat", "task-1", "b");
  refused("prompt", "relative/wt", "work", "task-1");
  refused("prompt", wt, "work", "work");
  refused("prompt", wt, "work", "review");
  refused("prompt", wt, "work", "task-0");
  refused("prompt", wt, "detail", "task-1");
  refused("prompt", wt, "detail");
  refused("prompt", wt, "again", "task-1");
  refused("prompt", wt, "respond", "task-1");
  refused("prompt", wt, "work", "integration");
  const { workdir } = flowJson("status", wt);
  assert.ok(!existsSync(join(workdir, "prompts")), "a refused prompt wrote prompts/");
  for (const flags of [
    ["--entry", "sync", "--base", "pj/88", "--parent", "88", "--from", "main", "--tmp", tmp],
    ["--entry", "pr", "--base", "main", "--pr", "7", "--head", "feat/x"],
  ]) {
    setup();
    printed(flow("begin", wt, ...flags, "--level", "standard", "--source", "default"));
    const result = flow("prompt", wt, "design");
    assert.equal(result.status, 1, flags.join(" "));
    assert.equal(
      lines(result.stderr).at(-1),
      "flow: design needs a run begun with --entry standalone or --entry issue",
    );
    assert.ok(!existsSync(join(flowJson("status", wt).workdir, "prompts")), flags.join(" "));
  }
});

test("seats stops no-change on a clean tree, no-evidence with file in round 1, committed after a commit or with no merge in progress, writing no prompt, then writes the seat prompt of each seat of the level without a seat file", () => {
  setup();
  const none = flowJson("seats", wt, "task-1");
  assert.deepEqual([none.status, none.reason], ["stop", "no-run"]);
  const W = begun(...STANDALONE, "--level", "standard", "--source", "default");
  const stops = (scope: string, reason: string) => {
    const d = flowJson("seats", wt, scope);
    assert.deepEqual([d.status, d.reason], ["stop", reason], JSON.stringify(d));
    assert.ok(
      !existsSync(join(W, "prompts")),
      `seats ${scope} stopped ${reason} and wrote a prompt`,
    );
    return d;
  };
  stops("task-1", "no-change");
  stops("merge", "committed");
  write(join(wt, "a"), "changed\n");
  assert.equal(stops("task-1", "no-evidence").file, `${W}/review/task-1-evidence.md`);
  evidenceFile(join(W, "review/task-1-evidence.md"));
  const shown = JSON.parse(
    printed(
      spawnSync("bash", [levelSh, "show", wt, "standard"], { cwd: main, env, encoding: "utf8" }),
    ),
  );
  const d = flowJson("seats", wt, "task-1");
  assert.deepEqual(d, {
    status: "ok",
    scope: "task-1",
    round: 1,
    prompts: [
      {
        kind: "seat",
        path: `${W}/prompts/seat-task-1-a.md`,
        agent: "workflow-reviewer",
        model: shown.seats.a.model,
        effort: shown.seats.a.effort,
        fallback: shown.seats.a.fallback,
        seat: "a",
      },
    ],
  });
  holds(read(`${W}/prompts/seat-task-1-a.md`), "Write your seat file as `task-1-round-1-a.md`");
  seatFile(join(W, "review/task-1-round-1-a.md"), "none");
  assert.deepEqual(flowJson("seats", wt, "task-1").prompts, []);
  git(wt, "commit", "-q", "-am", "too early");
  rmSync(join(W, "prompts"), { recursive: true });
  stops("task-1", "committed");
  setup();
  const H = begun(...STANDALONE, "--level", "high", "--source", "default");
  write(join(wt, "a"), "changed\n");
  evidenceFile(join(H, "review/task-1-evidence.md"));
  assert.deepEqual(
    flowJson("seats", wt, "task-1").prompts.map((one: Record<string, unknown>) => one["seat"]),
    ["a", "b"],
  );
  seatFile(join(H, "review/task-1-round-1-a.md"), "none");
  assert.deepEqual(
    flowJson("seats", wt, "task-1").prompts.map((one: Record<string, unknown>) => one["path"]),
    [`${H}/prompts/seat-task-1-b.md`],
  );
  refused("seats", wt);
  refused("seats", wt, "task-1", "a");
  refused("seats", wt, "work");
});
