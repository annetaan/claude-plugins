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
  git(wt, "commit", "-q", "-am", "the first commit");
  const logLine = captured(git(wt, "log", "--oneline", "-1"));
  roundFile(
    join(W, "review/work-round-1.md"),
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
    ["work work", "work-work", "workflow-worker", shown.agents["workflow-worker"]],
    ["seat work a", "seat-work-a", "workflow-reviewer", shown.seats.a],
    ["seat work b", "seat-work-b", "workflow-reviewer", shown.seats.b],
    ["again work", "again-work", "", null],
    ["respond work", "respond-work", "", null],
    ["commit work", "commit-work", "workflow-worker", shown.agents["workflow-worker"]],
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
  for (const name of ["work-work", "seat-work-a", "report"]) {
    holds(prompt(name), logLine);
  }
  let text = prompt("work-work");
  holds(text, `Design: ${W}/design.md`);
  holds(text, `Handover notes: ${W}/notes.md`);
  holds(text, "Branch: feat");
  holds(text, "This run comes from issue #12.");
  lacks(text, "Plan:");
  lacks(text, "detail/");
  text = prompt("seat-work-b");
  holds(text, `Run a probe with: ${plugin}/scripts/flow.sh run ${wt} b <probe dir>`);
  holds(text, "The design is issue #12. Its checked decisions bind.");
  holds(text, `Adaptations: ${W}/adaptations.md`);
  text = prompt("again-work");
  holds(text, `Adaptations: ${W}/adaptations.md`);
  holds(text, "`work-round-2-a.md`");
  holds(prompt("respond-work"), `The review is ${W}/review/work-round-1.md.`);
  holds(prompt("respond-work"), `**After two failed fixes** in \`${plugin}/shared/judgement.md\``);
  text = prompt("commit-work");
  holds(text, "`# Issue #12: `");
  holds(text, `Read \`${skills}/workflow/roles/work.md\` first`);
  holds(text, `Follow **Committing** in \`${skills}/workflow/roles/work.md\`.`);
  holds(text, `Handover notes: ${W}/notes.md`);
  holds(text, "notes for the next issue, five lines at most");
  holds(text, "or into several when that helps a reader");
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
  ({ text } = prompted("seat", "merge", "a"));
  holds(text, "MERGE_HEAD");
  holds(text, "The evidence is `merge-evidence.md`.");
  holds(text, "Write your seat file as `merge-round-1-a.md`");
  lacks(text, `Design: ${W}/design.md`);
  lacks(text, "issue #");
  ({ text } = prompted("commit", "merge"));
  holds(text, "git commit --no-edit");
  lacks(text, "The change passed review");
  ({ text } = prompted("seat", "work", "b"));
  holds(text, `Design: ${W}/design.md`);
  holds(text, `Under review: the change of ${W}/design.md.`);
  holds(text, "Write your seat file as `work-round-1-b.md`");
  holds(
    text,
    "The request is issue #5. Read it with `gh issue view 5 --json title,body,comments`.",
  );
  lacks(text, "MERGE_HEAD");
  ({ text } = prompted("work", "work"));
  holds(text, "Branch: none");
  ({ text } = prompted("commit", "work"));
  holds(text, "The change passed review");
  holds(text, "or into several when that helps a reader");
  for (const name of readdirSync(join(W, "prompts")).filter((file) => file.endsWith(".md"))) {
    const each = read(join(W, "prompts", name));
    if (name !== "seat-work-b.md") {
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
  const { json, path, text } = prompted("design");
  assert.equal(path, `${W}/prompts/design.md`);
  assert.equal(json.agent, "workflow-design");
  holds(
    text,
    `Read \`${skills}/workflow/roles/design.md\` first and follow the role it describes.\n`,
  );
  holds(
    text,
    "The request is issue #5. Read it with `gh issue view 5 --json title,body,comments`.",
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

test("prompt: commit and report carry the capped paragraphs when not-approved.md exists, also in round 1", () => {
  setup();
  const W = begun(...STANDALONE, "--express", "--level", "high", "--source", "default");
  const capped = `The change did not pass review: the run left review without approve, and ${W}/not-approved.md lists what it left open.`;
  const notApproved = `Open the work report with a heading \`## Not approved\` that copies ${W}/not-approved.md as it is`;
  holds(prompted("commit", "work").text, "The change passed review.");
  lacks(prompted("commit", "work").text, capped);
  lacks(prompted("report").text, notApproved);
  write(join(W, "not-approved.md"), "- No seat reported in round 1.\n");
  const commit = prompted("commit", "work").text;
  holds(commit, capped);
  lacks(commit, "The change passed review.");
  holds(prompted("report").text, notApproved);
  roundFile(join(W, "review", "work-round-1.md"), "None.", "None.", "changes-requested");
  holds(prompted("commit", "work").text, capped);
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
  const { json, path, text } = prompted("design-review");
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
  holds(text, `Design: ${W}/design.md\n`);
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
  prompted("work", "work");
  const { phases } = JSON.parse(read(join(W, "run.json"))) as {
    readonly phases: readonly { phase: string; start: string; end: string | null }[];
  };
  assert.deepEqual(
    phases.map(({ phase, end }) => [phase, end === null ? "open" : "closed"]),
    [
      ["design", "closed"],
      ["design-review", "closed"],
      ["work", "open"],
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

test("prompt gives a seat the round 1 wording in round 1 and the restart wording from round 2 on", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  let { text } = prompted("seat", "work", "a");
  holds(text, "The evidence is `work-evidence.md`.");
  holds(text, "Write your seat file as `work-round-1-a.md`");
  lacks(text, "You start in round");
  roundFile(
    join(W, "review/work-round-1.md"),
    "None.",
    captured(finding("R1.1")),
    "changes-requested",
  );
  ({ text } = prompted("seat", "work", "a"));
  holds(
    text,
    "The reply of the last round is `work-round-1-reply.md`, and the round file of the last round is `work-round-1.md`.",
  );
  holds(text, "You start in round 2.");
  holds(text, "Write your seat file as `work-round-2-a.md`");
  lacks(text, "`work-evidence.md`");
  roundFile(
    join(W, "review/merge-round-1.md"),
    "None.",
    captured(finding("R1.1")),
    "changes-requested",
  );
  ({ text } = prompted("seat", "merge", "a"));
  holds(text, "You start in round 2.");
  holds(text, "Write your seat file as `merge-round-2-a.md`");
  lacks(text, "## Walk");
});

test("prompt tells a fresh worker about uncommitted changes in round 1 of the work, and appends the respond lines to work from round 2 on in every scope", () => {
  setup();
  const W = begun(...STANDALONE, "--level", "high", "--source", "default");
  const leftOver = "already holds uncommitted changes from an earlier session of this run";
  const gone = "If you did not take part in the earlier rounds, the session that did is gone";
  const implement = `Implement the design in ${W}/design.md.`;
  let { text } = prompted("work", "work");
  holds(text, implement);
  lacks(text, leftOver);
  lacks(text, gone);
  lacks(text, "The review is");
  write(join(wt, "a"), "half done\n");
  ({ text } = prompted("work", "work"));
  holds(text, `The working tree of \`${wt}\` ${leftOver}`);
  holds(text, `Keep what fits ${W}/design.md and finish what is left.`);
  holds(text, "Write `work-evidence.md` under the review files.");
  lacks(text, "The review is");
  for (const scope of ["work", "merge"]) {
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

test("prompt keeps the text of a placeholder inside a commit subject as it is, and a second call overwrites the file", () => {
  setup();
  begun(...STANDALONE, "--level", "standard", "--source", "default");
  write(join(wt, "a"), "more\n");
  git(wt, "commit", "-q", "-am", "fix <WT> and <k> in the prompt");
  const { path, text } = prompted("work", "work");
  holds(text, "fix <WT> and <k> in the prompt");
  writeFileSync(path, "stale\n");
  prompted("work", "work");
  assert.equal(read(path), text);
});

test("prompt stops with no-run, and exits 1 on a bad kind, scope, seat or argument count, on detail, on a task or integration scope, on seat b at standard, on design in a pr or a sync run, and on again and respond before the scope's first round file", () => {
  setup();
  const d = flowJson("prompt", wt, "work", "work");
  assert.deepEqual([d.status, d.reason], ["stop", "no-run"]);
  printed(flow("begin", wt, ...STANDALONE, "--level", "standard", "--source", "default"));
  refused("prompt", wt);
  refused("prompt", wt, "bogus", "work");
  refused("prompt", wt, "work");
  refused("prompt", wt, "work", "work", "a");
  refused("prompt", wt, "report", "work");
  refused("prompt", wt, "design", "work");
  refused("prompt", wt, "decisions", "work");
  refused("prompt", wt, "seat", "work");
  refused("prompt", wt, "seat", "work", "c");
  refused("prompt", "relative/wt", "work", "work");
  refused("prompt", wt, "work", "task-1");
  refused("prompt", wt, "seat", "task-1", "a");
  refused("prompt", wt, "work", "review");
  refused("prompt", wt, "detail", "work");
  refused("prompt", wt, "detail", "task-2");
  refused("prompt", wt, "seat", "integration", "a");
  const seatB = flow("prompt", wt, "seat", "work", "b");
  assert.equal(seatB.status, 1, seatB.stderr);
  assert.equal(lines(seatB.stderr).at(-1), "flow: level standard runs no seat b");
  refused("prompt", wt, "again", "work");
  refused("prompt", wt, "respond", "work");
  refused("prompt", wt, "work", "integration");
  const { workdir } = flowJson("status", wt);
  assert.ok(
    !existsSync(join(workdir, "prompts/seat-work-b.md")),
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
    assert.equal(
      lines(result.stderr).at(-1),
      "flow: design needs a run begun with --entry standalone or --entry issue",
    );
    assert.ok(!existsSync(join(flowJson("status", wt).workdir, "prompts")), flags.join(" "));
  }
});
