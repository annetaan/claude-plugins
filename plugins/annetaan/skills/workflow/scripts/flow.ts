import type { RunResult } from "../../../scripts/command.ts";
import { statusLine, type Output } from "../../../scripts/status.ts";
import { called, settled, start } from "../../../scripts/command-line.ts";
import {
  command,
  many,
  matching,
  oneOf,
  optional,
  required,
  some,
  text,
  type Form,
  type Kind,
} from "../../../scripts/pure/arguments.ts";
import { RUNNERS } from "../../../scripts/pure/settings-file.ts";
import { runSeat } from "../../../scripts/seats.ts";
import { LEVELS, SEATS, SOURCES } from "../../../scripts/pure/agent-table.ts";
import { CALLED_KINDS, promptCall } from "./pure/prompt-kinds.ts";
import { isScope } from "../../../scripts/pure/review-file.ts";
import {
  beginFields,
  DELIVERIES,
  designSessionOf,
  ENTRIES,
  RUN_MODES,
} from "../../../scripts/pure/run-record.ts";
import { normPath, begin, status, designSession, record } from "../../../scripts/flow-run.ts";
import { approaches, prompt, seatPrompts } from "./flow-prompts.ts";
import { find, mentions, lint, verify, round } from "./flow-review.ts";
import { decisions, mergeRun, pullRequest } from "./flow-finish.ts";

const absolute = (shown: string): Kind<string> =>
  matching(shown, (path) => (path.startsWith("/") ? normPath(path) : null), "an absolute path");

const worktree = absolute("<WT>");

const scope = matching("<scope>", (word) => (isScope(word) ? word : null), "task-<k> or merge");

const positive = (shown: string): Kind<number> =>
  matching(
    shown,
    (word) => (/^[1-9][0-9]*$/u.test(word) ? Number(word) : null),
    "a positive integer",
  );

const seconds = matching(
  "<seconds>",
  (word) => (/^[0-9]+$/u.test(word) ? Number(word) : null),
  "a whole number of seconds",
);

const FORM: Form<Output> = {
  script: "flow",
  lead: `<WT>, <file>, <probe dir> and <judgement file> are absolute paths; <scope> is task-<k> or merge;
<seat> is a or b.
Every subcommand prints one JSON object with "status" and exits 0. A "stop" carries "reason" and "message".
Exit 1 means a usage error or an unexpected failure.
A prompt entry is {"kind","path","agent","model","effort","fallback"}, as prompt prints it, with its kind.`,
  commands: {
    run: command({
      about: `Snapshot the working tree of <WT>, put the seat's worktree at the snapshot, copy <probe dir>/tree over it and
run <probe dir>/run.sh there. The seat keeps its ignored files, such as installed dependencies, between runs.
ok    {"status":"ok","seat","snapshot","exit","lines","output"}, output the last 40 lines
stop  outside (<probe dir> is not under <WT>/work-reports/), no-script (no run.sh), busy (another run holds
      the seat), unknown (<WT> is no worktree of a clone), snapshot`,
      takes: {
        wt: required(worktree),
        seat: required(oneOf(SEATS)),
        probe: required(text("probe dir")),
      },
      flags: {},
      run: ({ wt, seat, probe }) => statusLine(runSeat(wt, seat, probe)),
    }),
    begin: command({
      about: `Make the run's work directory under <WT>/work-reports/ with review/ and seats/, take HEAD as the start, and
name it <stamp>-<start>, with -2 and on when the work-reports/ of a worktree of the clone, the main one
included, already holds that name, under the clone lock. Write the start, the entry's fields and the phases (a
run from an issue opens design) to run.json. issue takes --issue, --mode ask, normal,
auto or driven, and --decisions in every mode but ask; pr takes --pr, --head and --mode normal or auto.
mode is who the run asks; driven is an auto run whose issue.sh take printed driven true.
The entry's fields are "entry","base","level","source" and then
issue: "issue","mode","decisions" (null in mode ask),"designSession" (null until flow.sh design-session),
       "pullRequest" (null until flow.sh pull-request, then {"number","commit"})
pr:    "pr","head","mode"
ok    {"status":"ok","start","workdir",<the entry's fields>,"phases"}
stop  unknown, not-ignored (work-reports/ is not ignored), begun (the worktree already holds a run)`,
      takes: { wt: required(worktree) },
      flags: {
        "--entry": required(oneOf(ENTRIES)),
        "--base": required(text("branch")),
        "--level": required(oneOf(LEVELS)),
        "--source": required(oneOf(SOURCES)),
        "--pr": optional(positive("<n>")),
        "--head": optional(text("branch")),
        "--issue": optional(positive("<n>")),
        "--mode": required(oneOf(RUN_MODES)),
        "--decisions": optional(oneOf(DELIVERIES)),
      },
      run: ({ wt, ...given }) => statusLine(begin(wt, settled(beginFields(given)))),
    }),
    status: command({
      about: `ok    {"status":"ok","start",<the entry's fields, as begin prints them>,"phases","workdir","branch",
      "agents","seats","progress","dirty","merging","tasks","next","files","scope"}; progress is the commits since the
      start; dirty is true when git status shows a change, merging when MERGE_HEAD exists; tasks is the names of
      the ### <k>. headings under ## Tasks in plan.md, null when plan.md is missing or does not lint; next is the
      step to run, one of design, approaches, design-file, plan-file, open-questions, detail, bring-base-in, merge-task,
      implement, seats, verify, respond, round-cap, commit, push, pull-request, decisions and done,
      never decisions when decisions is null; approaches once the design session is recorded and while
      approaches/fork.md exists and design.md does not; design-file while design.md is missing or fails flow.sh lint;
      push, and once pushed pull-request, until flow.sh pull-request
      recorded HEAD as its commit, then decisions until delivered of decisions.json is HEAD too, so a commit after
      done starts at push again, and a branch gone from origin with no later commit stays done; a task is
      done once its scope is approved and committed, counted as the smaller of the approved task scopes and the commits since the start; the steps of a task run in task-<k> for the first
      task not done, detail first when k is 2 or more and detail/task-<k>.md is missing; once not-approved.md
      exists the first task not done goes to commit while the tree is dirty, and then to the finish steps, and no
      later task runs; files.notApproved is its path or null, files.plan the path of plan.md or null,
      files.decisions the path of decisions.md or null,
      files.details the paths of detail/task-<k>.md in order; scope is task-<k> or merge while the run is in one,
      and then also "round" (the next round),"cap","verdict" (the last one),"open":[{"id","stood","reply"}],
      "seatFiles" (the seats whose file of the next round exists) and "evidence" (whether the evidence file the
      next round reads exists)
stop  no-run`,
      takes: { wt: required(worktree) },
      flags: {},
      run: ({ wt }) => statusLine(status(wt)),
    }),
    "design-session": command({
      about: `Record which runner the design session is on, agy with its conversationId or claude; a later call replaces
an earlier one. It closes the design phase. A run from a pull request has no design session and exits 1.
ok    {"status":"ok","designSession"}
stop  no-run`,
      takes: {
        wt: required(worktree),
        runner: required(oneOf(RUNNERS)),
        id: optional(text("conversationId")),
      },
      flags: {},
      run: ({ wt, runner, id }) =>
        statusLine(designSession(wt, settled(designSessionOf(runner, id)))),
    }),
    lint: command({
      about: `Check a seat file, a reply, an evidence file, a decisions.md, a plan.md, a design.md or an options.md (see
Files below). It reads the file, the files beside it (design.md and figures/ beside a decisions.md) and the work
directory's mentions.json, nothing else. Fix the file by each reason's fix until ok is true.
ok    {"status":"ok","ok","kind","reasons":[{"code","fix"}...]}; kind is seat, reply, evidence, decisions,
      plan, design, options, or null with the code name for any other file name, a round file among them; a plan.md
      fails with tasks (no ## Tasks, or no task under it), number (the tasks do not count 1, 2 and on) and reason
      (a task heading not followed by a Reason: line); a design.md with approaches (## Approaches is missing,
      stands twice or is out of shape); an options.md with forks (the title, the forks or the No fork: line),
      options (a fork with fewer than 2 or more than 4, or an id that is wrong or stands twice) and dropped (a
      fork that does not end with Dropped:)
stop  no-file`,
      takes: { file: required(absolute("<file>")) },
      flags: {},
      run: ({ file }) => statusLine(lint(file)),
    }),
    find: command({
      about: `Search the Markdown files git tracks or does not ignore in <WT> for each phrase, any run of spaces and line
breaks matching any other. line is where the match starts, text the lines it spans.
ok    {"status":"ok","hits":[{"phrase","path","line","text"}...]}`,
      takes: { wt: required(worktree), phrases: some(text("phrase")) },
      flags: {},
      run: ({ wt, phrases }) => statusLine(find(wt, phrases)),
    }),
    mentions: command({
      about: `Take the names git diff <start> removed from Markdown: a backticked name of a removed line that no added line
and no file other than Markdown holds, and a removed heading no Markdown file has any more. Find each as flow.sh find
does, and write the hits to mentions.json in the work directory. An evidence file linted beside it judges
each path and name of the hits under ## Mentions.
ok    {"status":"ok","names":[<name>...],"hits":[{"name","path","line","text"}...],"file"}
stop  no-run`,
      takes: { wt: required(worktree) },
      flags: {},
      run: ({ wt }) => statusLine(mentions(wt)),
    }),
    seats: command({
      about: `Check the handover, then write the seat prompt of round <r> of each seat the level runs that has no seat file
of round <r> yet, seat a's first. An empty prompts means every seat has reported: run verify.
ok    {"status":"ok","scope","round","prompts":[<prompt entry> with "seat"...]}
stop  no-run, committed (task-<k>: <k> or more commits since the start; merge: MERGE_HEAD is gone),
      no-change (task-<k>: a clean tree), no-evidence with "file" (round 1 only: the evidence file is
      missing); none writes a prompt`,
      takes: { wt: required(worktree), scope: required(scope) },
      flags: {},
      run: (given) => statusLine(seatPrompts(given.wt, given.scope)),
    }),
    verify: command({
      about: `Run again the command of every finding the last round left open and of every finding in the seat files of
the next round of each seat the level runs, seat a's first, and write drafts/<scope>-round-<r>.md. Exit 0 is
resolved, non-zero stands, and stands again when the finding stood before. When the round holds nothing to
judge (no new finding, every earlier finding resolved, a seat file from every seat, each with ## Not run
None.), write drafts/<scope>-round-<r>-judgement.md with Seats: from the level and every section None., and
run round on it. --fallback names a seat of the level started on its fallback, once each.
ok    {"status":"ok","scope","round","draft","dropouts",
      "earlier":[{"id","command","exit","output","state","reply"}],
      "new":[{"id","seat","number","title","command","exit","output"}],
      "dropped":[{"seat","number","title","command","why"}],"judged"}; judged is what round printed, ok or
      stop, or null when the round holds something to judge
stop  no-run; an earlier finding whose command cannot be run again exits 1 and writes no draft`,
      takes: { wt: required(worktree), scope: required(scope) },
      flags: { "--fallback": many(oneOf(SEATS)) },
      run: (given) => statusLine(verify(given.wt, given.scope, given["--fallback"])),
    }),
    round: command({
      about: `Write review/<scope>-round-<r>.md from drafts/<scope>-round-<r>.md and the judgement file (see Files below),
with its verdict: approve when nothing is kept, no earlier finding stands and the evidence of the latest code
change exists, otherwise changes-requested. Then write the prompt of the next turn: commit on approve,
respond on changes-requested below the cap, none at the cap.
ok    {"status":"ok","round","verdict","open","cap","prompt"}; prompt is a prompt entry or null
stop  no-run, no-draft (run verify first), judgement with "line","why","fix" (why is shape, unknown-id,
      twice, not-disagree, no-reason or unjudged; fix that line and run round again), no-evidence with "file";
      none writes a prompt`,
      takes: {
        wt: required(worktree),
        scope: required(scope),
        judgement: required(absolute("<judgement file>")),
      },
      flags: {},
      run: (given) => statusLine(round(given.wt, given.scope, given.judgement)),
    }),
    record: command({
      about: `Write changes.diff, git diff origin/<base>...HEAD, to the work directory. Then write the pull request head,
Closes #<issue>, when the run has an issue, then ## Approaches of design.md, in a run from an issue, after the rest of
log.md and in place of one already there, then one Phase: line per closed phase and the Level: line at the
end of log.md,
Level: <level> (<source>) · design <agy|claude|none> · tasks <n> · rounds <n> · findings <n>, where design is
the runner design-session recorded last, none without a design session, tasks the task scopes with a round
file, rounds their round files and findings the new findings of those rounds. It closes the finish phase.
ok    {"status":"ok","line","phases","diff"}; diff is the path of changes.diff
stop  no-run, no-log, no-review, no-approaches (a run from an issue whose design.md is missing or has no
      ## Approaches; nothing is written)`,
      takes: { wt: required(worktree) },
      flags: {},
      run: ({ wt }) => statusLine(record(wt)),
    }),
    approaches: command({
      about: `Read the files of approaches/ in the work directory, name the step of the comparison that comes next and write
the prompts that step needs. step is the first of these whose file is missing or blank: widen (widen-claude.md,
widen-agy.md), narrow (options.md), deepen (option-<f>-<o>.md, one per option of options.md), choose
(comparison.md), doubt (doubt.md), then settle. An options.md with a No fork: line goes from narrow to settle.
prompts holds one entry per missing file of widen, deepen and doubt, and is empty for the steps of the design
session. It opens the phase approaches with a prompt and closes it at settle. A run from a pull request exits 1.
ok    {"status":"ok","step","prompts":[<prompt entry> with "runner" and "write"...]}; runner is claude or agy,
      write the path the agent writes; with runner agy the agent, effort and fallback are null and model is a
      model of agy
stop  no-run, no-fork (no approaches/fork.md), malformed with "reasons":[{"code","fix"}...] (options.md fails
      flow.sh lint); none writes a prompt`,
      takes: { wt: required(worktree) },
      flags: {},
      run: ({ wt }) => statusLine(approaches(wt)),
    }),
    prompt: command({
      about: `Write the prompt of one sub-agent call from prompts/<kind>.md to prompts/ of the work directory, and make the
Scratch: directory it names, scratch/design or scratch/work. report, design and decisions take no scope;
work, again, respond, commit and detail take one. detail needs task-<k> with k of 2 or more,
design a run from an issue, decisions a run begun with --decisions issue or pr.
design reads the labels and the comments of the run's issue with gh, and exits 1 with no prompt when the read
fails; no other kind reads GitHub. Its prompt carries the line
Cut: allowed      in a run whose mode is driven, when the issue is not labelled planned and was
                  never cut
Cut once:         in any run, when the issue carries the comment **[plan-issues]** Cut
It opens and closes the phases the kind starts and ends; detail opens and closes none.
ok    {"status":"ok","path","agent","model","effort","fallback"}; agent, model, effort and fallback are
      null for again and respond, which only a live session takes; design adds "tree",
      the lines of git status --porcelain in <WT>
stop  no-run`,
      takes: {
        wt: required(worktree),
        kind: required(oneOf(CALLED_KINDS)),
        scope: optional(scope),
      },
      flags: {},
      run: (given) => statusLine(prompt(given.wt, settled(promptCall(given.kind, given.scope)))),
    }),
    "pull-request": command({
      about: `Look up the run's pull request on GitHub, from the branch of <WT> into the run's base, and record its number
and the commit HEAD as pullRequest in run.json, {"number","commit"}. It is the open one, else one whose head
is HEAD, merged or closed, never one from a fork. A second call at the same HEAD gives the same. A run from a pull
request exits 1.
ok    {"status":"ok","number","url"}
stop  no-run, no-pull-request (none, or <WT> is on no branch), gh; none writes run.json`,
      takes: { wt: required(worktree) },
      flags: {},
      run: ({ wt }) => statusLine(pullRequest(wt)),
    }),
    decisions: command({
      about: `File one issue labelled decision per entry of decisions.md, each pointing at pull request #<pr>, write each
to decisions.json, {"delivered","filed":[...]}, and skip the entries whose title its filed lists. None. files
nothing. Every ok leaves delivered at the commit HEAD. A run sets the delivered of an earlier one to null before
anything else, so a stop never leaves a commit in it, and a second run delivers the rest. Then put the section
## Decision issues, one line - #<number> <title> per issue of filed, into the body of #<pr> right
after its Closes #<issue> line, or in place of the section it already holds. A run begun
with --decisions pr files no issue and creates no label: it puts the section ## Run decisions, one
### <title> per entry with its seven parts as #### headings folded in <details>, into the body of #<pr> the
same way, in place of the section up to the next # or ## heading or Phase: or Level: line, then writes
decisions.json with filed []. None. calls no gh. A run in mode ask or from a pull request exits 1 before any gh call.
It draws each figure into figures/<name>.png with Google Chrome or Chromium, or the program ANNETAAN_CHROME names,
stops drawing after 180 seconds, and attaches the pictures with gh --attach. A figure that could not be drawn or
uploaded stops nothing: the body gets the line > **Figure missing:** <alt text> in its place, with a second quoted
line that names /annetaan:explain-decision add-image #<n>, the command that adds it later, then the hidden
comment <!-- annetaan-figure 1 <name> gzip+base64, the HTML gzipped and in base64 on one line, and -->. <n> is
the issue or the pull request that holds the figure. An issue gets it in one read and one edit after it is filed,
and when either fails the command stands without it. A body over 65,000 characters goes without these comments
and commands. A second pr run whose section differs only in the targets of
its images is unchanged.
ok    {"status":"ok","filed":[{"title","number","url","missing"}...],"reported":[{"title","missing"}...],"body"},
      filed with earlier runs included, reported the entries a pr run put in the body, [] with --decisions issue;
      missing is [{"figure":<alt text>,"why"}...], [] when every figure stands; body is written, unchanged, or
      none when nothing is filed or reported and gh is not called
stop  no-run, no-decisions, malformed with "reasons":[{"code","fix"}...] before any gh call, gh (with
      "filed" when gh pr view or gh pr edit failed after the filing; a pr run writes no decisions.json)`,
      takes: { wt: required(worktree), pr: required(positive("<pr>")) },
      flags: {},
      run: ({ wt, pr }) => statusLine(decisions(wt, pr)),
    }),
    merge: command({
      about: `Merge pull request #<pr> of a run from an issue into its base once every check on it passes. --wait is how long to
wait for a first check to register, --ceiling how long to wait for every check to finish, by default the job
timeouts of the workflows that run on the pull request plus 30 minutes, both capped by
CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS. It leaves the issue, the worktree and the branches alone. It stops
not-auto, before it reads GitHub, in a run whose mode is neither auto nor driven. In a run whose mode is driven, it reads the issue once more after the checks settled and merges only when the issue is
open, assigned to your login alone and carries driving and no doing. It stops closed when the issue is closed,
whoever holds it, and not-driven when it is open and held otherwise, with nothing merged and the pull request
left as it is. When the issue is closed because somebody merged the pull request meanwhile, it ends ok. A run
from a pull request exits 1.
conflict is a pull request that conflicts with its base before the checks, or once GitHub refused the merge
because the base moved while the checks ran.
ok    {"status":"ok","pr","method"}
stop  no-run, not-auto, not-the-pr (the head is not the branch of <WT> or the base is not the run's), draft, review,
      conflict, no-merge-method, no-checks, checks-unreadable, checks-failed, checks-timeout, closed,
      not-driven, merge-failed`,
      takes: { wt: required(worktree), pr: required(positive("<pr>")) },
      flags: { "--wait": optional(seconds), "--ceiling": optional(seconds) },
      run: (given) =>
        statusLine(mergeRun(given.wt, given.pr, given["--wait"] ?? 300, given["--ceiling"])),
    }),
  },
  tail: `Files. A section with nothing in it reads None. alone. Lines inside a code fence are no heading and no entry.
seat file <scope>-round-<r>-<seat>.md
  # <title>
  ## Findings
  ### 1. <title>
  Command: \`<plugin>/skills/workflow/scripts/flow.sh run <WT> <seat> <probe dir>\`
  Printed: exit <n>, <the decisive lines>
  Required: <what the design or its criteria require>
  ## Not run
  - <entry>: <why>
evidence file <scope>-evidence.md or <scope>-round-<r>-evidence.md
  # <title>
  ## Acceptance criteria
  - changes: <criterion>         or keeps:
    - before: <output>           optional, the run before the change
    - ran: <command>
    - saw: <output>              or - not run: <why>, for a missing environment only
  ## Flows                       optional, entries as above with no label
  ## Reproduced first            optional
  - ran: <command>
    - saw: <output>
  ## Mentions                    optional, one bullet per path and name of mentions.json
  - \`<path>\` \`<name>\`: unchanged: <why it still holds>    or fixed: <what changed>
reply <scope>-round-<r>-reply.md, beside its round file
  # <title>
  - R<r>.<n> fixed: <what changed>. ran: <command>; saw: <output>; siblings: <command>; saw: <output>
  - R<r>.<n> disagree: <reason>
  A stands again finding's line also carries assumed: <what both answers took for granted>.
decisions.md
  # Decisions
  ## <scope>: <what was decided>
  Area: technology, infrastructure, database, delivery or question, one question entry per line of
  design.md that starts with Answered: and ends with (by model)
  ### Background
  ### Place and size
  ### What was decided
  ### Options compared            holds a Markdown table
  ### If it stays or is overturned
  A figure is a line of its own in one of the parts above, at most 3 per entry, drawn from figures/<name>.html
  beside decisions.md, of at most 8,000 bytes:
  ![<alt text>](./figures/<name>.html)
  ### Where it landed
  - \`<path>\`
  ### To overturn it
  \`\`\`text
  /annetaan:workflow <the full request>
  \`\`\`
options.md, in approaches/ of the work directory
  # Options
  ## 1. <fork>                   2 to 4 options each, or No fork: <why> alone in place of every fork
  ### 1.1 <option>
  <one or two sentences>
  ### 1.2 <option>
  <one or two sentences>
  Dropped:                       ends each fork, Dropped: none when none was dropped
  - <option>: <why>
design.md holds one ## Approaches
  ## Approaches
  No fork: <why>                 alone, or one block per fork:
  Widened on one model alone: <why>    only when it was, before the first block
  ### <fork>
  | Option | Its shape here | What it gives | What it costs | When it breaks | When to choose it |
  | --- | --- | --- | --- | --- | --- |
  Recommended: <option>, because <why>
  Others lose: <one sentence per option>
  Overturned by: <what would change the choice>
  Answered: <option>             once a person picked it, <option> (by model) in an auto run
plan.md, beside design.md
  ## Tasks
  ### 1. <name, the commit subject>
  Reason: <what a reviewer can judge in this task without reading the others>, or whole for one task
  <what the task delivers of design.md>
  ### 2. <name>
judgement file drafts/<scope>-round-<r>-judgement.md
  Seats: <the model each seat ran on>
  ## Keep
  - R<r>.<n>, R<r>.<m>
    Required: <text>
    Breaks: <text>
  ## Drop
  - R<r>.<n>: <reason>
  ## Earlier
  - R<i>.<j> stands: <reason>    or resolved: <reason>, for a draft line marked ; reply: disagree
  ## Not run
  - <entry>`,
};

export const flow = (args: readonly string[]): RunResult => called(FORM, args);

start(import.meta.url, FORM);
