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
  issueReads,
  settingsSh,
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
  FROM_ISSUE,
  fromIssueIn,
  write,
  wt,
} from "./flow-fixtures.ts";
import { DRAWING_RULES } from "../../plugins/annetaan/scripts/pure/page.ts";
import { cutComment } from "../../plugins/annetaan/scripts/pure/cut.ts";

const plugin = join(scripts, "..");
const skills = join(plugin, "skills");
const throughDots = `${scripts}/../scripts/flow.sh`;

const PLACEHOLDER =
  /<(skills|plugin|WT|MAIN|branch|WORKDIR|START|head|progress|scope|round|last|k|prev|seat|n|P|pull|pull commit)>/;

const prompted = (...args: readonly string[]) => {
  const json = JSON.parse(
    printed(
      spawnSync("bash", [throughDots, "prompt", wt, ...args], {
        cwd: main,
        env,
        encoding: "utf8",
      }),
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

const PR_RUN = [
  "--entry",
  "pr",
  "--base",
  "main",
  "--pr",
  "7",
  "--head",
  "feat/x",
  "--mode",
  "normal",
] as const;

const holds = (text: string, part: string): void => {
  assert.ok(text.includes(part), `lacks: ${part}`);
};

const lacks = (text: string, part: string): void => {
  assert.ok(!text.includes(part), `holds: ${part}`);
};

test("prompt writes each kind's file with the paths, the worktree line, the progress and the request's issue filled, and agent, model, effort and fallback from run.json's level", () => {
  setup();
  git(wt, "checkout", "-q", "-b", "feat");
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  write(join(wt, "a"), "more\n");
  evidenceFile(join(W, "review/task-1-evidence.md"));
  const shown = JSON.parse(
    printed(
      spawnSync("bash", [settingsSh, "show", wt, "high"], { cwd: main, env, encoding: "utf8" }),
    ),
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
  holds(text, "Branch: feat");
  holds(text, `Plan: ${W}/plan.md`);
  holds(text, `Task 1 of the plan in ${W}/plan.md is under review.`);
  lacks(text, "detail/");
  text = prompt("seat-task-1-b");
  holds(text, `Run a probe with: ${plugin}/scripts/flow.sh run ${wt} b <probe dir>`);
  holds(prompt("respond-task-1"), `The review is ${W}/review/task-1-round-1.md.`);
  holds(
    prompt("respond-task-1"),
    `**After two failed fixes** in \`${plugin}/shared/judgement.md\``,
  );
  text = prompt("commit-task-1");
  holds(text, `Read \`${skills}/workflow/roles/work.md\` first`);
  holds(text, `Follow **Committing** in \`${skills}/workflow/roles/work.md\`.`);
  holds(text, "Turn it into **one commit**");
  text = prompt("decisions");
  holds(text, "**Judging the decisions**");
  holds(text, `Design: ${W}/design.md`);
  holds(text, `The diff: ${W}/changes.diff`);
  holds(text, `Write: ${W}/decisions.md`);
  holds(text, `Figures: ${W}/figures/`);
  holds(text, DRAWING_RULES);
  lacks(text, "<drawing rules>");
  lacks(text, "<WORKDIR>");
  text = prompt("design");
  holds(text, "The request is issue #5.");
});

test("prompt picks the merge lines for the merge scope, the work lines for work, and the request's issue for a work seat of a run from an issue alone", () => {
  setup();
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  let { text } = prompted("work", "merge");
  holds(text, `Design: ${W}/merge.md`);
  holds(text, `Start point START: ${captured(git(wt, "rev-parse", "HEAD"))}`);
  holds(text, "`merge-evidence.md`");
  lacks(text, "Branch:");
  lacks(text, `Design: ${W}/design.md`);
  ({ text } = prompted("commit", "merge"));
  holds(text, "git commit --no-edit");
  lacks(text, "Turn it into **one commit**");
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
  }
});

test("prompt design on a run from an issue names the request's issue, the work directory and the scratch directory", () => {
  setup();
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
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
});

const MODES = ["ask", "normal", "express", "driven"] as const;

const EXPRESS_LINE = "Express: this run asks the user only a question that cannot be taken back.";

test("prompt: design carries the Express line in express and driven alone", () => {
  for (const mode of MODES) {
    setup();
    begun(...fromIssueIn(mode), "--level", "high", "--source", "default");
    const { text } = prompted("design");
    if (mode === "express" || mode === "driven") {
      holds(text, `${EXPRESS_LINE}\n\n`);
    } else {
      lacks(text, "Express:");
    }
  }
});

test("prompt: decisions carries no Express line and names the answers of the run", () => {
  setup();
  begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  lacks(prompted("decisions").text, "Express:");
  holds(
    prompted("decisions").text,
    "Answered by the run: the open questions whose Answered: line ends in (by model)",
  );
});

const CUT_LINE = "Cut: allowed. Read **An issue better cut** in your role file before you design.";

const CUT_ONCE_LINE =
  "Cut once: a run cut this issue into the planned issues its `**[plan-issues]** Cut` comment lists. Read **An issue that was cut** in your role file before you design.";

const LEVELED = ["--level", "high", "--source", "default"] as const;

const FILING = cutComment({ state: "filing", issues: [12] }, 3);
const CUT_COMPLETE = cutComment({ state: "complete", issues: [12, 13] }, 2);

test("prompt: design carries Cut: allowed in mode driven alone, on an issue neither planned nor cut", () => {
  setup();
  const W = begun(...fromIssueIn("driven"), ...LEVELED);
  const allowed = prompted("design").text;
  holds(allowed, `${EXPRESS_LINE}\n\n${CUT_LINE}\n\nWork directory: ${W}\n`);
  lacks(allowed, "Cut once:");
  issueReads({ labels: ["driving", "planned"] });
  lacks(prompted("design").text, "Cut");
  for (const comment of [FILING, CUT_COMPLETE]) {
    issueReads({ comments: [comment] });
    lacks(prompted("design").text, "Cut: allowed");
  }
  for (const mode of ["ask", "normal", "express"]) {
    setup();
    begun(...fromIssueIn(mode), ...LEVELED);
    lacks(prompted("design").text, "Cut");
  }
});

test("prompt: design of an issue that was cut carries the Cut once line in every mode", () => {
  for (const mode of MODES) {
    setup();
    const W = begun(...fromIssueIn(mode), ...LEVELED);
    for (const comment of [FILING, CUT_COMPLETE]) {
      issueReads({ comments: ["a person's words", comment] });
      const { text } = prompted("design");
      holds(text, `${CUT_ONCE_LINE}\n\nWork directory: ${W}\n`);
      lacks(text, "Cut: allowed");
    }
  }
});

test("prompt: design exits 1 and writes no prompt when the issue cannot be read", () => {
  setup();
  const W = begun(...FROM_ISSUE, ...LEVELED);
  issueReads(null);
  const unread = flow("prompt", wt, "design");
  assert.equal(unread.status, 1);
  assert.equal(lines(unread.stderr).at(-1), "flow: gh issue view 5 failed: HTTP 503");
  assert.ok(!existsSync(join(W, "prompts/design.md")), "a refused prompt wrote its file");
  prompted("report");
});

const ASK_DESIGN =
  "Decisions: ask. No question counts as one that can be taken back, and a fork in technology, infrastructure, database or delivery that the request and the code leave open is an open question too.";

const ASK_SEAT =
  "Decisions: ask. Raise each decision the change makes that the design does not settle, as **Decisions to approve** in";

const ASK_REPORT = "Give the approved decisions a heading of their own, `## Approved decisions`";

const askFlags = fromIssueIn("ask");

test("prompt: design of a run in mode ask carries the Decisions: ask line", () => {
  setup();
  const W = begun(...askFlags, "--level", "high", "--source", "default");
  holds(prompted("design").text, `${ASK_DESIGN}\n\nWork directory: ${W}\n`);
});

test("prompt: a seat prompt of a run in mode ask carries the Decisions: ask line", () => {
  setup();
  const W = begun(...askFlags, "--level", "high", "--source", "default");
  write(join(wt, "a"), "changed\n");
  evidenceFile(join(W, "review/task-1-evidence.md"));
  printed(flow("seats", wt, "task-1"));
  for (const seat of ["a", "b"]) {
    holds(read(join(W, `prompts/seat-task-1-${seat}.md`)), ASK_SEAT);
  }
});

test("prompt: decisions on a run in mode ask exits 1", () => {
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

test("prompt: decisions on a run from a pull request exits 1", () => {
  setup();
  const W = begun(...PR_RUN, "--level", "high", "--source", "default");
  const result = flow("prompt", wt, "decisions");
  assert.equal(result.status, 1);
  assert.equal(
    lines(result.stderr).at(-1),
    "flow: decisions needs a run begun with --decisions issue or pr",
  );
  assert.ok(!existsSync(join(W, "prompts")), "a refused prompt wrote a file");
});

test("prompt: the report prompt of a run in mode ask asks for ## Approved decisions", () => {
  setup();
  begun(...askFlags, "--level", "high", "--source", "default");
  holds(prompted("report").text, ASK_REPORT);
});

test("prompt: no prompt of a run in another mode carries Decisions: ask, and prompt decisions writes its file", () => {
  for (const [mode, decisions] of [
    ["normal", "issue"],
    ["normal", "pr"],
    ["express", "issue"],
    ["driven", "issue"],
  ] as const) {
    setup();
    const W = begun(...fromIssueIn(mode, decisions), "--level", "high", "--source", "default");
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
  const W = begun(...fromIssueIn("express"), "--level", "high", "--source", "default");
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

test("prompt: the report prompt names the earlier pull request and its commit once one is recorded, and neither before", () => {
  setup();
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const path = join(W, "run.json");
  const commit = "0123456789abcdef0123456789abcdef01234567";
  const earlier = `pull request #7, recorded at commit ${commit}`;
  const first = prompted("report").text;
  lacks(first, "recorded at commit");
  lacks(first, "gh pr view");
  write(
    path,
    `${JSON.stringify({ ...JSON.parse(read(path)), pullRequest: { number: 7, commit } })}\n`,
  );
  const second = prompted("report").text;
  holds(second, earlier);
  holds(second, "`gh pr view 7 --json state`");
});

test("prompt design-review on a run from an issue names its role, the request's issue to read before the design, the design and the work directory, for workflow-design-reviewer at the run's level", () => {
  setup();
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  const shown = JSON.parse(
    printed(
      spawnSync("bash", [settingsSh, "show", wt, "high"], { cwd: main, env, encoding: "utf8" }),
    ),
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
});

test("a run from an issue records design, then design-review from its prompt to the work prompt, in run.json", () => {
  setup();
  const W = begun(...FROM_ISSUE, "--level", "standard", "--source", "default");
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

test("prompt design-review exits 1 with nothing written on a run from a pull request", () => {
  setup();
  begun(...PR_RUN, "--level", "standard", "--source", "default");
  const result = flow("prompt", wt, "design-review");
  assert.equal(result.status, 1);
  assert.equal(
    lines(result.stderr).at(-1),
    "flow: design-review needs a run begun with --entry issue",
  );
  assert.ok(!existsSync(join(flowJson("status", wt).workdir, "prompts")));
  setup();
  printed(flow("begin", wt, ...FROM_ISSUE, "--level", "standard", "--source", "default"));
  refused("prompt", wt, "design-review", "task-1");
});

test("seats gives a seat the round 1 wording in round 1 and the restart wording from round 2 on", () => {
  setup();
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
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
});

test("prompt tells a fresh worker about uncommitted changes in round 1 of a task, and appends the respond lines to work from round 2 on in every scope", () => {
  setup();
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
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
  const W = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
  planned(W, "Add the reader", "Use the reader", "Drop the old path");
  const before = JSON.parse(read(join(W, "run.json"))).phases;
  const shown = JSON.parse(
    printed(
      spawnSync("bash", [settingsSh, "show", wt, "high"], { cwd: main, env, encoding: "utf8" }),
    ),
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
  const W = begun(...FROM_ISSUE, "--level", "standard", "--source", "default");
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

test("prompt again reads the same for every seat of the level: it names the files of the last round and the seat file by the letter of the seat", () => {
  for (const level of ["standard", "high"]) {
    setup();
    const W = begun(...FROM_ISSUE, "--level", level, "--source", "default");
    write(join(wt, "a"), "changed\n");
    evidenceFile(join(W, "review/task-1-evidence.md"));
    printed(flow("seats", wt, "task-1"));
    roundFile(
      join(W, "review/task-1-round-1.md"),
      "None.",
      captured(finding("R1.1")),
      "changes-requested",
    );
    const { text } = prompted("again", "task-1");
    for (const name of ["reply", "evidence"]) {
      holds(text, `${W}/review/task-1-round-1-${name}.md`);
    }
    holds(text, `${W}/review/task-1-round-1.md`);
    holds(text, `**Later rounds** in \`${skills}/workflow/roles/review.md\``);
    holds(text, "`task-1-round-2-`, the letter of your seat and `.md`");
    lacks(text, "seat b");
    lacks(text, "Seat a");
  }
});

test("prompt keeps the text of a placeholder inside a commit subject as it is, and a second call overwrites the file", () => {
  setup();
  begun(...FROM_ISSUE, "--level", "standard", "--source", "default");
  write(join(wt, "a"), "more\n");
  git(wt, "commit", "-q", "-am", "fix <WT> and <k> in the prompt");
  const { path, text } = prompted("work", "task-1");
  holds(text, "fix <WT> and <k> in the prompt");
  writeFileSync(path, "stale\n");
  prompted("work", "task-1");
  assert.equal(read(path), text);
});

test("prompt stops with no-run, and exits 1 on a bad kind, scope or argument count, on detail of task-1 or of no scope, on task-0, on design in a pr run, and on again and respond before the scope's first round file", () => {
  setup();
  const d = flowJson("prompt", wt, "work", "task-1");
  assert.deepEqual([d.status, d.reason], ["stop", "no-run"]);
  printed(flow("begin", wt, ...FROM_ISSUE, "--level", "standard", "--source", "default"));
  refused("prompt", wt);
  refused("prompt", wt, "bogus", "task-1");
  refused("prompt", wt, "work");
  refused("prompt", wt, "work", "task-1", "a");
  refused("prompt", wt, "report", "task-1");
  refused("prompt", wt, "design", "task-1");
  refused("prompt", wt, "decisions", "task-1");
  refused("prompt", "relative/wt", "work", "task-1");
  refused("prompt", wt, "work", "task-0");
  refused("prompt", wt, "detail", "task-1");
  refused("prompt", wt, "detail");
  refused("prompt", wt, "again", "task-1");
  refused("prompt", wt, "respond", "task-1");
  const { workdir } = flowJson("status", wt);
  assert.ok(!existsSync(join(workdir, "prompts")), "a refused prompt wrote prompts/");
  setup();
  begun(...PR_RUN, "--level", "standard", "--source", "default");
  const result = flow("prompt", wt, "design");
  assert.equal(result.status, 1);
  assert.equal(lines(result.stderr).at(-1), "flow: design needs a run begun with --entry issue");
  assert.ok(!existsSync(join(flowJson("status", wt).workdir, "prompts")));
});

test("seats stops no-change on a clean tree, no-evidence with file in round 1, committed after a commit or with no merge in progress, writing no prompt, then writes the seat prompt of each seat of the level without a seat file", () => {
  setup();
  const none = flowJson("seats", wt, "task-1");
  assert.deepEqual([none.status, none.reason], ["stop", "no-run"]);
  const W = begun(...FROM_ISSUE, "--level", "standard", "--source", "default");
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
      spawnSync("bash", [settingsSh, "show", wt, "standard"], { cwd: main, env, encoding: "utf8" }),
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
  const H = begun(...FROM_ISSUE, "--level", "high", "--source", "default");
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
  refused("seats", wt, "task-0");
});
