import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, normalize } from "node:path";
import { environment, git, run, type RunOptions, type RunResult } from "./command.ts";
import { excludePaths, realPath, worktreeList } from "./clone.ts";
import { withCloneLock } from "./fetch.ts";
import { tryLock, unlock } from "./lock.ts";
import {
  IMPOSSIBLE_FILE,
  IMPOSSIBLE_REASONS,
  expandMissing,
  impossibleFlags,
  modelSignature,
  upsertImpossibleEntry,
  type ImpossibleEntry,
  type ImpossibleFlags,
} from "./pure/impossible.ts";
import { cutStanceOf, readCutMark, type CutStance } from "./pure/cut.ts";
import { diffLines, headingsOf, type Mention, phraseHits, retiredNames } from "./pure/mentions.ts";
import { firstFree, stampOf } from "./pure/reports.ts";
import { DIGIT, splitLines, squeeze } from "./pure/text.ts";
import {
  ended,
  entry,
  Failure,
  statusLine,
  stop,
  Stopped,
  UsageError,
  type StatusObject,
} from "./status.ts";
import { stampedIn } from "./work-reports.ts";
import { ownHeadMarked } from "./worktrees.ts";
import { includeIgnored } from "./include-copy.ts";
import {
  AGENTS,
  LEVEL_SEATS,
  SEATS,
  parseRecordLine,
  recordLine,
  type ModelEffort,
  type Seat,
} from "./pure/agent-table.ts";
import {
  DECISION_LABEL,
  DECISIONS,
  DECISIONS_RECORD,
  decisionBody,
  byModelAnswers,
  decisionEntries,
  filedIssue,
  filedNames,
  withDecisionSection,
  withRunDecisions,
  type FiledIssue,
} from "./pure/decisions-file.ts";
import { render } from "./pure/prompt-template.ts";
import {
  isoSeconds,
  parsePhaseLine,
  phaseLine,
  transitionPhase,
  type ClosedPhase,
  type PhaseEvent,
} from "./pure/phases.ts";
import { withFallback } from "./pure/level-file.ts";
import { driveIssue } from "./drive-run.ts";
import { mergeAfterChecks, readMerge } from "./pr-merge.ts";
import { field, mergeFlags } from "./pure/pr-checks.ts";
import {
  DISAGREE,
  draftText,
  droppedLine,
  fields,
  isScope,
  lintReasons,
  nothingToJudge,
  MENTIONS_FILE,
  openSummary,
  parseReview,
  planReasons,
  planTasks,
  printed,
  raisedBlock,
  recordCounts,
  runArgs,
  scopeState,
  section,
  type Block,
  type ReviewDir,
  type RunArgs,
} from "./pure/review-file.ts";
import {
  emptyJudgement,
  evidenceWanted,
  judgementFault,
  parseJudgement,
  roundText,
  seatsLine,
  type JudgementFault,
} from "./pure/round-file.ts";
import {
  beginFlags,
  designSessionArgs,
  nextStep,
  parseRecord,
  HEAD_LINE,
  prHead,
  statusFields,
  type DesignSession,
  type RunFiles,
  type RunRecord,
} from "./pure/run-record.ts";

const USAGE = `usage: flow.sh <subcommand> ...      <WT>, <file>, <probe dir> and <judgement file> are absolute paths;
                                      <scope> is task-<k> or merge; <seat> is a or b
Every subcommand prints one JSON object with "status" and exits 0. A "stop" carries "reason" and "message".
Exit 1 means a usage error or an unexpected failure.

flow.sh run <WT> <seat> <probe dir>
  Snapshot the working tree of <WT>, put the seat's worktree at the snapshot, copy <probe dir>/tree over it and
  run <probe dir>/run.sh there. The seat keeps its ignored files, such as installed dependencies, between runs.
  ok    {"status":"ran","seat","snapshot","exit","lines","output"}, output the last 40 lines
  stop  outside (<probe dir> is not under <WT>/work-reports/), no-script (no run.sh), busy (another run holds
        the seat), unknown (<WT> is no worktree of a clone), snapshot
flow.sh close <WT>
  Remove the seats; safe when there is none, and when <WT> is already gone.
  ok    {"status":"closed","removed":[<path>...]}
flow.sh begin <WT> --entry <entry> --base <branch> --level <level> --source <source>
              [--pr <n> --head <branch>] [--issue <n>] [--decisions <issue|pr|ask>] [--express]
  Make the run's work directory under <WT>/work-reports/ with review/ and seats/, take HEAD as the start, and
  name it <stamp>-<start>, with -2 and on when the work-reports/ of a worktree of the clone, the main one
  included, already holds that name, under the clone lock. Write the start, every flag and the phases (a
  standalone run opens design) to run.json. standalone takes --issue and --decisions, and may take --express,
  which does not go with --decisions ask; pr takes --pr and --head. express is true with --express and false
  without. decisions is null for pr.
  ok    {"status":"ok","start","workdir",<every flag>,"express","decisions","phases"}
  stop  unknown, not-ignored (work-reports/ is not ignored), begun (the worktree already holds a run)
flow.sh status <WT>
  ok    {"status":"ok","start","entry","base","head","level","source","issue","pr",
        "express","decisions","designSession","phases","workdir","branch","agents","seats","progress","dirty",
        "merging","tasks","next","files","scope"}; progress is the commits since the start; dirty is true when
        git status shows a change, merging when MERGE_HEAD exists; tasks is the names of the ### <k>. headings
        under ## Tasks in plan.md, null when plan.md is missing or does not lint; next is the step to run, one of
        design, design-file, plan-file, design-review, open-questions, detail, bring-base-in, merge-task,
        implement, seats, verify, respond, round-cap, commit, push, decisions and done, never decisions
        with decisions ask; a task is done once its scope is approved and committed, counted as the smaller of
        the approved task scopes and the commits since the start; the steps of a task run in task-<k> for the
        first task not done, detail first when k is 2 or more and detail/task-<k>.md is missing; once
        not-approved.md exists the first task not done goes to commit while the tree is dirty, and then to the
        finish steps, and no later task runs; files.notApproved is its path or null, files.plan the path of
        plan.md or null, files.details the paths of detail/task-<k>.md in order; scope is task-<k> or merge
        while the run is in one,
        and then also "round" (the next round),"cap","verdict" (the last one),"open":[{"id","stood","reply"}],
        "seatFiles" (the seats whose file of the next round exists) and "evidence" (whether the evidence
        file the next round reads exists)
  stop  no-run
flow.sh design-session <WT> <runner> [<conversationId>]
  Record which runner the design session is on, agy with its conversationId or claude; a later call replaces
  an earlier one. It closes the design phase.
  ok    {"status":"ok","designSession"}
  stop  no-run
flow.sh lint <file>
  Check a seat file, a reply, an evidence file, a decisions.md or a plan.md (see Files below). It reads the
  file, the files beside it (design.md beside a decisions.md) and the work directory's mentions.json, nothing
  else. Fix the file by each reason's fix until ok is true.
  ok    {"status":"ok","ok","kind","reasons":[{"code","fix"}...]}; kind is seat, reply, evidence, decisions,
        plan, or null with the code name for any other file name, a round file among them; a plan.md fails
        with tasks (no ## Tasks, or no task under it), number (the tasks do not count 1, 2 and on) and reason
        (a task heading not followed by a Reason: line)
  stop  no-file
flow.sh find <WT> <phrase>...
  Search the Markdown files git tracks or does not ignore in <WT> for each phrase, any run of spaces and line
  breaks matching any other. line is where the match starts, text the lines it spans.
  ok    {"status":"ok","hits":[{"phrase","path","line","text"}...]}
flow.sh mentions <WT>
  Take the names git diff <start> removed from Markdown: a backticked name of a removed line that no added line
  and no file other than Markdown holds, and a removed heading no Markdown file has any more. Find each as flow.sh find
  does, and write the hits to mentions.json in the work directory. An evidence file linted beside it judges
  each path and name of the hits under ## Mentions.
  ok    {"status":"ok","names":[<name>...],"hits":[{"name","path","line","text"}...],"file"}
  stop  no-run
flow.sh seats <WT> <scope>
  Check the handover, then write the seat prompt of round <r> of each seat the level runs that has no seat file
  of round <r> yet, seat a's first. An empty prompts means every seat has reported: run verify.
  ok    {"status":"ok","scope","round","prompts":[<prompt entry> with "seat"...]}
  stop  no-run, committed (task-<k>: <k> or more commits since the start; merge: MERGE_HEAD is gone),
        no-change (task-<k>: a clean tree), no-evidence with "file" (round 1 only: the evidence file is
        missing); none writes a prompt
flow.sh verify <WT> <scope> [--fallback <seat>]...
  Run again the command of every finding the last round left open and of every finding in the seat files of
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
  stop  no-run; an earlier finding whose command cannot be run again exits 1 and writes no draft
flow.sh round <WT> <scope> <judgement file>
  Write review/<scope>-round-<r>.md from drafts/<scope>-round-<r>.md and the judgement file (see Files below),
  with its verdict: approve when nothing is kept, no earlier finding stands and the evidence of the latest code
  change exists, otherwise changes-requested. Then write the prompt of the next turn: commit on approve,
  respond on changes-requested below the cap, none at the cap.
  ok    {"status":"ok","round","verdict","open","cap","prompt"}; prompt is a prompt entry or null
  stop  no-run, no-draft (run verify first), judgement with "line","why","fix" (why is shape, unknown-id,
        twice, not-disagree, no-reason or unjudged; fix that line and run round again), no-evidence with "file";
        none writes a prompt
flow.sh record <WT>
  Write changes.diff, git diff origin/<base>...HEAD, to the work directory. Then write the pull request head,
  Closes #<issue>, when the run has an issue, then one Phase: line per closed phase and the Level: line at the
  end of log.md,
  Level: <level> (<source>) · design <agy|claude|none> · tasks <n> · rounds <n> · findings <n>, where design is
  the runner design-session recorded last, none without a design session, tasks the task scopes with a round
  file, rounds their round files and findings the new findings of those rounds. It closes the finish phase.
  ok    {"status":"ok","line","phases","diff"}; diff is the path of changes.diff
  stop  no-run, no-log, no-review
flow.sh prompt <WT> <kind> [<scope>]
  Write the prompt of one sub-agent call from prompts/<kind>.md to prompts/ of the work directory, and make the
  Scratch: directory it names, scratch/design or scratch/work. report, design, design-review and decisions take
  no scope; work, again, respond, commit and detail take one. detail needs task-<k> with k of 2 or more,
  design-review a standalone run, decisions a run begun with --decisions issue or pr.
  design reads the labels and the comments of the run's issue with gh, and in a Herdr.app terminal with hc whether
  ex-drive started the run, and exits 1 with no prompt when a read fails; no other kind reads GitHub. Its prompt
  carries the line
  Cut: allowed      in an express run ex-drive started on the issue, when the issue is not labelled planned and
                    was never cut
  Cut once:         in any run, when the issue carries the comment **[plan-issues]** Cut
  It opens and closes the phases the kind starts and ends; detail opens and closes none.
  ok    {"status":"ok","path","agent","model","effort","fallback"}; agent, model, effort and fallback are
        null for again and respond, which only a live session takes; design and design-review add "tree",
        the lines of git status --porcelain in <WT>
  stop  no-run
A prompt entry is {"kind","path","agent","model","effort","fallback"}, as prompt prints it, with its kind.
flow.sh decisions <WT> <pr>
  File one issue labelled decision per entry of decisions.md, each pointing at pull request #<pr>, write each
  to decisions.json, and skip the entries decisions.json lists. None. files nothing. Every ok writes
  decisions.json, [] when nothing was filed. Then put the section
  ## Decision issues, one line - #<number> <title> per issue of decisions.json, into the body of #<pr> right
  after its Closes #<issue> line, or in place of the section it already holds. A run begun
  with --decisions pr files no issue and creates no label: it puts the section ## Run decisions, one
  ### <title> per entry with its Area: line and its four parts as #### headings, into the body of #<pr> the
  same way, in place of the section up to the next # or ## heading or Phase: or Level: line, then writes
  decisions.json as []. None. calls no gh. A run begun with --decisions ask exits 1 before any gh call.
  ok    {"status":"ok","filed":[{"title","number","url"}...],"reported":[<title>...],"body"}, filed with
        earlier runs included, reported the titles a pr run put in the body, [] with --decisions issue; body is
        written, unchanged, or none when nothing is filed or reported and gh is not called
  stop  no-run, no-decisions, malformed with "reasons":[{"code","fix"}...] before any gh call, gh (with
        "filed" when gh pr view or gh pr edit failed after the filing; a pr run writes no decisions.json)
flow.sh merge <WT> <pr> [--wait <seconds>] [--ceiling <seconds>]
  Merge pull request #<pr> of a standalone run into its base once every check on it passes. --wait is how long to
  wait for a first check to register, --ceiling how long to wait for every check to finish, by default the job
  timeouts of the workflows that run on the pull request plus 30 minutes, both capped by
  CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS. It leaves the issue, the worktree and the branches alone. In a run that
  ex-drive started, it reads the issue once more after the checks settled and stops not-driven, with nothing
  merged, when the drive no longer holds it. A run that is not standalone exits 1.
  conflict is a pull request that conflicts with its base before the checks, or once GitHub refused the merge
  because the base moved while the checks ran.
  ok    {"status":"merged","pr","method"}
  stop  no-run, not-the-pr (the head is not the branch of <WT> or the base is not the run's), draft, review,
        conflict, no-merge-method, no-checks, checks-unreadable, checks-failed, checks-timeout, not-driven,
        merge-failed
flow.sh impossible <WT> --reason <reason> [--request <text>] [--check <text>] [--missing <text>]
  Under the clone lock, add /IMPOSSIBLE.md to the clone's info/exclude, then append the run's entry to
  IMPOSSIBLE.md in the main worktree, or replace the entry whose Report: names the same work directory.
  <reason> is ${IMPOSSIBLE_REASONS.join(", ")}. --request defaults to #<issue> and the first
  # heading of design.md, --check to the findings review/ leaves open, and --missing vague, check or model stands
  for its sentence. Model: is the design runner and the models the run's level gives the worker and the seats.
  ok    {"status":"ok","path","action","entry"}; action is appended or updated; entry has "date","request",
        "level","source","runner","model","reason","check","missing","report"
  stop  unknown, no-run

Files. A section with nothing in it reads None. alone. Lines inside a code fence are no heading and no entry.
seat file <scope>-round-<r>-<seat>.md
  # <title>
  ## Findings
  ### 1. <title>
  Command: \`<plugin>/scripts/flow.sh run <WT> <seat> <probe dir>\`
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
  ## <title>
  Area: technology, infrastructure, database, delivery or question, one question entry per line of
  design.md that starts with Answered: and ends with (by model)
  ### What was decided
  ### Other options and why this one
  ### Where it landed
  - \`<path>\`
  ### To overturn it
  \`\`\`text
  /annetaan:workflow <the full request>
  \`\`\`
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
  - <entry>
`;

const PLUGIN = dirname(import.meta.dirname);
const SKILLS = join(PLUGIN, "skills");
const PROMPTS = join(SKILLS, "workflow", "prompts");
const TAIL = 40;

const exists = (path: string): boolean => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

const isDirectory = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

const normPath = (path: string): string => {
  const normal = normalize(path);
  return normal.length > 1 && normal.endsWith("/") ? normal.slice(0, -1) : normal;
};

const seatPath = (wt: string, seat: string): string =>
  join(dirname(wt), `review-${basename(wt)}-${seat}`);

const lockPath = (wt: string, where: string, seat: string): string => {
  const common = git(where, ["rev-parse", "--git-common-dir"]).trim();
  return join(
    isAbsolute(common) ? common : join(where, common),
    `panel-${basename(wt)}-${seat}.lockdir`,
  );
};

const nearestCloneDir = (wt: string): string | null => {
  let where = wt;
  while (!isDirectory(where)) {
    const parent = dirname(where);
    if (parent === where) {
      return null;
    }
    where = parent;
  }
  return run(["git", "-C", where, "rev-parse", "--git-dir"]).code === 0 ? where : null;
};

const worktreesByPath = (where: string): ReadonlyMap<string, boolean> =>
  new Map(worktreeList(where).map((entry) => [realPath(entry.path), entry.prunable]));

const requireLiveWt = (wt: string): void => {
  const where = nearestCloneDir(wt);
  if (where === null || where !== wt || worktreesByPath(wt).get(realPath(wt)) !== false) {
    stop("unknown", `${wt} is no worktree of a clone`);
  }
};

const snapshot = (wt: string): string => {
  const head = git(wt, ["rev-parse", "HEAD"]).trim();
  const holder = mkdtempSync(
    join(git(wt, ["rev-parse", "--absolute-git-dir"]).trim(), "panel-index-"),
  );
  const indexEnv: RunOptions = { env: environment({ GIT_INDEX_FILE: join(holder, "index") }) };
  let tree: string;
  try {
    git(wt, ["read-tree", "HEAD"], indexEnv);
    const added = run(["git", "-C", wt, "add", "-A"], indexEnv);
    if (added.code !== 0) {
      stop("snapshot", `cannot snapshot ${wt}: ${added.stderr.trim()}`);
    }
    tree = git(wt, ["write-tree"], indexEnv).trim();
  } finally {
    rmSync(holder, { recursive: true, force: true });
  }
  const ident = environment({
    GIT_AUTHOR_NAME: "panel",
    GIT_AUTHOR_EMAIL: "panel@localhost",
    GIT_COMMITTER_NAME: "panel",
    GIT_COMMITTER_EMAIL: "panel@localhost",
    GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z",
    GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z",
  });
  return git(wt, ["commit-tree", tree, "-p", head, "-m", "review snapshot"], { env: ident }).trim();
};

const prepare = (wt: string, seat: string, snap: string): string => {
  const path = seatPath(wt, seat);
  let known = worktreesByPath(wt).get(realPath(path));
  if (known === true) {
    git(wt, ["worktree", "prune"]);
    known = undefined;
  }
  if (known === false) {
    git(path, ["checkout", "--quiet", "--force", "--detach", snap]);
    git(path, ["clean", "-fd", "--quiet"]);
  } else if (exists(path)) {
    throw new Failure(`${path} exists and is no worktree of this clone`);
  } else {
    git(wt, ["worktree", "add", "--quiet", "--detach", path, snap]);
    includeIgnored(path);
  }
  return path;
};

const SEAT_NAMES: readonly string[] = SEATS;

const runProbe = (wt: string, seat: string, given: string): StatusObject => {
  const probe = realPath(given);
  if (!SEAT_NAMES.includes(seat)) {
    throw new Failure(`no such seat: ${seat}`);
  }
  try {
    requireLiveWt(wt);
    const reports = `${realPath(join(wt, "work-reports"))}/`;
    if (!probe.startsWith(reports)) {
      stop("outside", `${probe} is not under ${reports}`);
    }
    const script = join(probe, "run.sh");
    if (!isFile(script)) {
      stop("no-script", `${probe} has no run.sh`);
    }
    const lock = lockPath(wt, wt, seat);
    if (!tryLock(lock)) {
      stop("busy", `seat ${seat} is held by another run`);
    }
    try {
      const snap = snapshot(wt);
      const path = prepare(wt, seat, snap);
      const overlay = join(probe, "tree");
      if (isDirectory(overlay)) {
        cpSync(overlay, path, { recursive: true, force: true, verbatimSymlinks: true });
      }
      const result = run(["bash", "-c", 'exec bash "$1" 2>&1', "probe", script], { cwd: path });
      const lines = splitLines(result.stdout);
      return {
        status: "ran",
        seat,
        snapshot: snap,
        exit: result.code,
        lines: lines.length,
        output: lines.slice(-TAIL).join("\n"),
      };
    } finally {
      unlock(lock);
    }
  } catch (error) {
    if (error instanceof Stopped) {
      return error.fields;
    }
    throw error;
  }
};

export const closeSeats = (wt: string): readonly string[] => {
  const where = nearestCloneDir(wt);
  if (where === null) {
    return [];
  }
  const removed: string[] = [];
  for (const seat of SEATS) {
    const path = seatPath(wt, seat);
    const known = worktreesByPath(where).get(realPath(path));
    if (known === undefined) {
      continue;
    }
    if (known) {
      git(where, ["worktree", "prune"]);
    } else {
      git(where, ["worktree", "remove", "--force", path]);
    }
    removed.push(path);
    rmSync(lockPath(wt, where, seat), { recursive: true, force: true });
  }
  return removed;
};

const runsIn = (root: string): readonly string[] =>
  stampedIn(root).filter((name) => isFile(join(root, name, "run.json")));

const begin = (wt: string, fields: Omit<RunRecord, "start" | "phases">): StatusObject => {
  requireLiveWt(wt);
  const ignored = run(["git", "-C", wt, "check-ignore", "-q", "work-reports/"]);
  if (ignored.code === 1) {
    stop("not-ignored", `work-reports/ is not ignored in ${wt}`);
  }
  if (ignored.code !== 0) {
    throw new Failure(`git check-ignore failed: ${ignored.stderr.trim()}`);
  }
  const root = join(wt, "work-reports");
  const [earlier] = runsIn(root);
  if (earlier !== undefined) {
    return stop("begun", `${join(root, earlier)} already holds the run of ${wt}`);
  }
  const start = git(wt, ["rev-parse", "HEAD"]).trim();
  const workdir = withCloneLock(wt, (): string => {
    const taken = worktreeList(wt).flatMap((one) => {
      const reports = join(one.path, "work-reports");
      return isDirectory(reports) ? readdirSync(reports) : [];
    });
    const name = firstFree(`${stampOf(new Date())}-${start.slice(0, 7)}`, new Set(taken));
    for (const sub of ["review", "seats"]) {
      mkdirSync(join(root, name, sub), { recursive: true });
    }
    return join(root, name);
  });
  const phases = transitionPhase(
    [],
    { kind: "begin", entry: fields.entry },
    isoSeconds(new Date()),
  );
  const record: RunRecord = { start, ...fields, phases };
  writeFileSync(join(workdir, "run.json"), `${JSON.stringify(record)}\n`);
  if (fields.entry === "pr" && fields.head !== null) {
    ownHeadMarked(wt, fields.head);
  }
  return { status: "ok", start, workdir, ...fields, phases };
};

const currentRun = (wt: string): { readonly workdir: string; readonly record: RunRecord } => {
  const root = join(wt, "work-reports");
  const names = runsIn(root);
  const [name] = names;
  if (name === undefined) {
    return stop("no-run", `no work directory under ${root} holds a run.json`);
  }
  if (names.length > 1) {
    throw new Failure(`two runs under ${root}: ${names.join(", ")}`);
  }
  const workdir = join(root, name);
  const path = join(workdir, "run.json");
  const record = parseRecord(readFileSync(path, "utf8"));
  if (record === null) {
    throw new Failure(`${path} holds no run.json of this plugin version`);
  }
  return { workdir, record };
};

const updatePhases = (workdir: string, runRecord: RunRecord, event: PhaseEvent): RunRecord => {
  const phases = transitionPhase(runRecord.phases, event, isoSeconds(new Date()));
  if (phases === runRecord.phases) {
    return runRecord;
  }
  const updated = { ...runRecord, phases };
  writeFileSync(join(workdir, "run.json"), `${JSON.stringify(updated)}\n`);
  return updated;
};

const gitFacts = (
  wt: string,
  start: string,
): {
  readonly main: string;
  readonly branch: string | null;
  readonly progress: readonly string[];
  readonly dirty: boolean;
  readonly merging: boolean;
} => {
  const entries = worktreeList(wt);
  const here = realPath(wt);
  return {
    main: entries[0]?.path ?? "",
    branch: entries.find((one) => realPath(one.path) === here)?.branch ?? null,
    progress: splitLines(git(wt, ["log", "--oneline", `${start}..HEAD`])),
    dirty: git(wt, ["status", "--porcelain"]).trim() !== "",
    merging: run(["git", "-C", wt, "rev-parse", "--verify", "--quiet", "MERGE_HEAD"]).code === 0,
  };
};

const PLAN = "plan.md";

const DETAIL = /^task-([1-9][0-9]*)\.md$/u;

const runFiles = (workdir: string): RunFiles => {
  const present = (name: string): string | null => {
    const file = join(workdir, name);
    return isFile(file) ? file : null;
  };
  const detail = join(workdir, "detail");
  const details = isDirectory(detail)
    ? readdirSync(detail)
        .flatMap((name) => {
          const k = DETAIL.exec(name)?.[1];
          return k !== undefined && isFile(join(detail, name))
            ? [{ k: Number(k), path: join(detail, name) }]
            : [];
        })
        .toSorted((a, b) => a.k - b.k)
        .map((one) => one.path)
    : [];
  return {
    design: present("design.md"),
    plan: present(PLAN),
    details,
    merge: present("merge.md"),
    notApproved: present("not-approved.md"),
    designReview: present("design-review.md"),
    log: present("log.md"),
    decisionsRecord: present(DECISIONS_RECORD),
  };
};

const pushedTo = (wt: string, name: string | null): boolean => {
  if (name === null) {
    return false;
  }
  return (
    run(["git", "-C", wt, "merge-base", "--is-ancestor", "HEAD", `refs/remotes/origin/${name}`])
      .code === 0
  );
};

const mdFiles = (dir: string, prefix: string): readonly (readonly [string, string])[] =>
  isDirectory(dir)
    ? readdirSync(dir)
        .filter((name) => name.endsWith(".md") && isFile(join(dir, name)))
        .map((name) => [`${prefix}/${name}`, readFileSync(join(dir, name), "utf8")] as const)
    : [];

const trackedMd = (wt: string): readonly (readonly [string, string])[] =>
  git(wt, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.md"])
    .split("\0")
    .filter((rel) => rel !== "" && isFile(join(wt, rel)))
    .toSorted()
    .map((rel) => [rel, readFileSync(join(wt, rel), "utf8")] as const);

const find = (wt: string, phrases: readonly string[]): StatusObject => {
  const files = trackedMd(wt);
  return { status: "ok", hits: phrases.flatMap((phrase) => phraseHits(phrase, files)) };
};

const mentionsFile = (workdir: string): readonly (readonly [string, string])[] =>
  isFile(join(workdir, MENTIONS_FILE))
    ? [[MENTIONS_FILE, readFileSync(join(workdir, MENTIONS_FILE), "utf8")]]
    : [];

const mentions = (wt: string): StatusObject => {
  const { workdir, record: runRecord } = currentRun(wt);
  const diff = diffLines(
    git(wt, ["diff", "--no-color", "--no-ext-diff", "--no-renames", "-U0", runRecord.start, "--"]),
    (path) => git(wt, ["show", `${runRecord.start}:${path}`]),
  );
  const files = trackedMd(wt);
  const inCode = (name: string): boolean =>
    run(["git", "-C", wt, "grep", "-q", "--untracked", "-F", "-e", name, "--", ":!*.md"]).code ===
    0;
  const names = retiredNames(diff, new Set(files.flatMap(([, text]) => headingsOf(text))), inCode);
  const hits = names.flatMap((name) =>
    phraseHits(name, files).map(({ path, line, text }): Mention => ({ name, path, line, text })),
  );
  const file = join(workdir, MENTIONS_FILE);
  writeFileSync(file, `${JSON.stringify(hits, null, 2)}\n`);
  return { status: "ok", names, hits, file };
};

const workdirReview = (workdir: string): ReviewDir =>
  Object.fromEntries([
    ...mdFiles(join(workdir, "review"), "review"),
    ...mdFiles(join(workdir, "drafts"), "drafts"),
  ]);

const requireScope = (scope: string): void => {
  if (!isScope(scope)) {
    throw new Failure(`no such scope: ${scope}`);
  }
};

const status = (wt: string): StatusObject => {
  const { workdir, record } = currentRun(wt);
  const review = workdirReview(workdir);
  const { branch, progress, dirty, merging } = gitFacts(wt, record.start);
  const files = runFiles(workdir);
  const tasks = files.plan === null ? null : planTasks(readFileSync(files.plan, "utf8"));
  const pushed = pushedTo(wt, branch ?? record.head);
  const step = nextStep(record, { branch, progress, dirty, merging, pushed, tasks, files, review });
  return {
    status: "ok",
    ...statusFields(record, { workdir, branch, progress, dirty, merging, tasks, step, files }),
    ...(step.scope === null ? {} : scopeState(review, step.scope)),
  };
};

const designSession = (wt: string, session: DesignSession): StatusObject => {
  const { workdir, record: runRecord } = currentRun(wt);
  const phases = transitionPhase(
    runRecord.phases,
    { kind: "design-session" },
    isoSeconds(new Date()),
  );
  writeFileSync(
    join(workdir, "run.json"),
    `${JSON.stringify({ ...runRecord, designSession: session, phases })}\n`,
  );
  return { status: "ok", designSession: session };
};

const decisionsIn = (path: string): ReturnType<typeof decisionEntries> => {
  const design = join(dirname(path), "design.md");
  return decisionEntries(
    readFileSync(path, "utf8"),
    isFile(design) ? byModelAnswers(readFileSync(design, "utf8")) : 0,
  );
};

const lint = (path: string): StatusObject => {
  if (!isFile(path)) {
    stop("no-file", `${path} is no file`);
  }
  const found =
    basename(path) === DECISIONS
      ? { kind: "decisions", reasons: decisionsIn(path).reasons }
      : basename(path) === PLAN
        ? { kind: "plan", reasons: planReasons(readFileSync(path, "utf8")) }
        : lintReasons(
            Object.fromEntries([
              ...mdFiles(dirname(path), "review"),
              ...mentionsFile(dirname(dirname(path))),
            ]),
            `review/${basename(path)}`,
          );
  return { status: "ok", ok: found.reasons.length === 0, kind: found.kind, reasons: found.reasons };
};

const commandOf = (block: Block): { readonly command: string; readonly args: RunArgs | null } => {
  const got = fields(block, ["Command"])["Command"] ?? [];
  const text = got[0] ?? "";
  const quoted = got.length === 1 && text.length > 1 && text.startsWith("`") && text.endsWith("`");
  return quoted
    ? { command: text.slice(1, -1), args: runArgs(text.slice(1, -1)) }
    : { command: text, args: null };
};

const rerun = (args: RunArgs): StatusObject => runProbe(normPath(args.wt), args.seat, args.probe);

const TITLE_NUMBER = new RegExp(`^### (?:${DIGIT}+\\. )?`, "u");

const levelSeats = (level: string): readonly Seat[] =>
  SEATS.filter((seat) => LEVEL_SEATS[level]?.[seat] !== undefined);

const fallbackSeats = (level: string, flags: readonly string[]): ReadonlySet<Seat> => {
  const named = flags.filter((_, i) => i % 2 === 1);
  const allowed = levelSeats(level).filter((seat) => {
    const pair = LEVEL_SEATS[level]?.[seat];
    return pair !== undefined && withFallback(pair[0], pair[1]).fallback !== null;
  });
  const found = allowed.filter((seat) => named.includes(seat));
  if (found.length !== named.length) {
    throw new UsageError(
      `--fallback names a seat of level ${level} that has a fallback, once each: ${allowed.join(", ") || "none"}`,
    );
  }
  return new Set(found);
};

const judgeEmpty = (
  wt: string,
  workdir: string,
  scope: string,
  r: number,
  seats: string,
): StatusObject => {
  const path = join(workdir, "drafts", `${scope}-round-${r}-judgement.md`);
  writeFileSync(path, emptyJudgement(seats));
  try {
    return round(wt, scope, path);
  } catch (error) {
    if (error instanceof Stopped) {
      return error.fields;
    }
    throw error;
  }
};

const verify = (wt: string, scope: string, flags: readonly string[]): StatusObject => {
  requireScope(scope);
  const { workdir, record } = currentRun(wt);
  const fallbacks = fallbackSeats(record.level, flags);
  const dir = workdirReview(workdir);
  const state = scopeState(dir, scope);
  const r = state.round;
  const earlier: Record<string, unknown>[] = [];
  const added: Record<string, unknown>[] = [];
  const dropped: Record<string, unknown>[] = [];
  const dropouts: string[] = [];
  const earlierLines: string[] = [];
  const newBlocks: string[] = [];
  const droppedLines: string[] = [];
  for (const finding of state.open) {
    const id = finding.id;
    const { command, args } = commandOf(raisedBlock(dir, scope, id));
    if (args === null) {
      throw new Failure(`${id} could not be run again: its Command is not one flow.sh run line`);
    }
    const result = rerun(args);
    if (result.status === "stop") {
      throw new Failure(`${id} could not be run again: ${String(result["message"])}`);
    }
    const exit = Number(result["exit"]);
    const output = String(result["output"]);
    const word = exit === 0 ? "resolved" : finding.stood > 0 ? "stands again" : "stands";
    earlierLines.push(
      `- ${id} ${word}: ran: \`${command}\`; saw: ${printed({ exit, output })}${finding.reply === "disagree" ? DISAGREE : ""}`,
    );
    earlier.push({ id, command, exit, output, state: word, reply: finding.reply });
  }
  for (const seat of levelSeats(record.level)) {
    const key = `review/${scope}-round-${r}-${seat}.md`;
    if (dir[key] === undefined) {
      dropouts.push(seat);
      droppedLines.push(`- ${seat}: no seat file`);
      continue;
    }
    const gone = new Map<string, number[]>();
    section(parseReview(dir, key), "Findings").blocks.forEach((block, i) => {
      const number = i + 1;
      const title = (block[0] ?? "").replace(TITLE_NUMBER, "");
      const { command, args } = commandOf(block);
      let why: string | null;
      let result: StatusObject | null = null;
      if (args === null) {
        why = "command";
      } else {
        result = rerun(args);
        why =
          result.status === "stop"
            ? String(result["reason"])
            : Number(result["exit"]) === 0
              ? "exit-0"
              : null;
      }
      if (why !== null || result === null) {
        const reason = why ?? "command";
        gone.set(reason, [...(gone.get(reason) ?? []), number]);
        dropped.push({ seat, number, title, command, why: reason });
        return;
      }
      const id = `R${r}.${added.length + 1}`;
      const exit = Number(result["exit"]);
      const output = String(result["output"]);
      added.push({ id, seat, number, title, command, exit, output });
      newBlocks.push(
        `### ${id} ${title}\n\nFound by: ${seat}\nCommand: \`${command}\`\nPrinted: ${printed({ exit, output })}`,
      );
    });
    const lines = [...gone].map(([why, numbers]) => droppedLine(seat, why, numbers));
    droppedLines.push(...(lines.length > 0 ? lines : [`- ${seat}: none`]));
  }
  const draft = join(workdir, "drafts", `${scope}-round-${r}.md`);
  mkdirSync(dirname(draft), { recursive: true });
  writeFileSync(draft, draftText(scope, r, earlierLines, newBlocks, droppedLines));
  const judged = nothingToJudge(workdirReview(workdir), scope, r, levelSeats(record.level))
    ? judgeEmpty(wt, workdir, scope, r, seatsLine(LEVEL_SEATS[record.level] ?? {}, fallbacks))
    : null;
  return { status: "ok", scope, round: r, draft, dropouts, earlier, new: added, dropped, judged };
};

const judgementStop = (path: string, { line, why, id, fix }: JudgementFault): StatusObject =>
  stop("judgement", `${path} line ${line}: ${why}${id === null ? "" : ` ${id}`} — ${fix}`, {
    line,
    why,
    fix,
  });

const round = (wt: string, scope: string, judgementPath: string): StatusObject => {
  requireScope(scope);
  const { workdir, record: runRecord } = currentRun(wt);
  if (!isFile(judgementPath)) {
    throw new Failure(`no such file: ${judgementPath}`);
  }
  const dir = workdirReview(workdir);
  const r = scopeState(dir, scope).round;
  const key = `drafts/${scope}-round-${r}.md`;
  if (dir[key] === undefined) {
    return stop("no-draft", `no draft of round ${r} in ${join(workdir, key)}; run verify first`);
  }
  const draft = parseReview(dir, key);
  const judgement = parseJudgement(readFileSync(judgementPath, "utf8"));
  if ("why" in judgement) {
    return judgementStop(judgementPath, judgement);
  }
  const fault = judgementFault(judgement, draft);
  if (fault !== null) {
    return judgementStop(judgementPath, fault);
  }
  let verdict: "approve" | "changes-requested" = "changes-requested";
  if (judgement.keep.length === 0 && !judgement.earlier.some((entry) => entry.word === "stands")) {
    const wanted = evidenceWanted(dir, scope, r);
    if (wanted !== null) {
      const file = join(workdir, wanted);
      return stop("no-evidence", `approve needs ${file}`, { file });
    }
    verdict = "approve";
  }
  const path = join(workdir, "review", `${scope}-round-${r}.md`);
  writeFileSync(path, roundText(scope, r, draft, judgement, verdict));
  updatePhases(workdir, runRecord, { kind: "round", scope, round: r });
  const after = scopeState(workdirReview(workdir), scope);
  const next = verdict === "approve" ? "commit" : after.cap ? null : "respond";
  return {
    status: "ok",
    round: path,
    verdict,
    open: after.open.map((finding) => finding.id),
    cap: after.cap,
    prompt: next === null ? null : writePrompt(wt, next, scope, undefined),
  };
};

const agentOf = (kind: string): string | null => {
  switch (kind) {
    case "work":
    case "report":
    case "commit":
      return "workflow-worker";
    case "design":
    case "detail":
      return "workflow-design";
    case "design-review":
      return "workflow-design-reviewer";
    case "seat":
    case "decisions":
      return "workflow-reviewer";
    default:
      return null;
  }
};

const pairOf = (
  agent: string,
  kind: string,
  seat: Seat | undefined,
  level: string,
): ModelEffort => {
  if (kind !== "seat" && kind !== "decisions") {
    const pair = AGENTS[agent]?.[level];
    if (pair === undefined) {
      throw new Failure(`level ${level} runs no ${agent}`);
    }
    return pair;
  }
  const named = kind === "decisions" ? "a" : seat;
  const pair = named === undefined ? undefined : LEVEL_SEATS[level]?.[named];
  if (pair === undefined) {
    throw new Failure(`level ${level} runs no seat ${named ?? ""}`);
  }
  return pair;
};

type PromptEntry = {
  readonly kind: string;
  readonly path: string;
  readonly agent: string | null;
  readonly model: string | null;
  readonly effort: string | null;
  readonly fallback: { readonly model: string; readonly effort: string } | null;
};

const SCRATCH_OF: Readonly<Record<string, string>> = {
  design: "design",
  detail: "design",
  work: "work",
};

const TASK = /^task-([1-9][0-9]*)$/u;

const taskNumber = (scope: string | undefined): number | null => {
  const k = TASK.exec(scope ?? "")?.[1];
  return k === undefined ? null : Number(k);
};

const requireDecisionsStep = (record: Readonly<RunRecord>): void => {
  if (record.decisions === "ask") {
    throw new Failure("decisions needs a run begun with --decisions issue or pr");
  }
};

type IssueView = {
  readonly labels: readonly { readonly name: string }[];
  readonly comments: readonly { readonly body: string }[];
};

const readCutStance = (wt: string, record: Readonly<RunRecord>): CutStance => {
  const n = String(record.issue);
  const read = run(["gh", "issue", "view", n, "--json", "labels,comments"], { cwd: wt });
  if (read.code !== 0) {
    throw new Failure(`gh issue view ${n} failed: ${read.stderr.trim()}`);
  }
  const issue = JSON.parse(read.stdout) as IssueView;
  return cutStanceOf({
    express: record.express,
    driven: driveIssue() === record.issue,
    planned: issue.labels.some(({ name }) => name === "planned"),
    marked: issue.comments.some(({ body }) => readCutMark(body) !== null),
  });
};

const writePrompt = (
  wt: string,
  kind: string,
  scope: string | undefined,
  seat: Seat | undefined,
): PromptEntry => {
  if (scope !== undefined) {
    requireScope(scope);
  }
  const { workdir, record } = currentRun(wt);
  const k = taskNumber(scope);
  if (kind === "detail" && (k === null || k < 2)) {
    throw new Failure(`detail needs task-<k> with k of 2 or more: ${scope ?? "none"}`);
  }
  if (kind === "design" && record.entry !== "standalone") {
    throw new Failure("design needs a run begun with --entry standalone");
  }
  if (kind === "design-review" && record.entry !== "standalone") {
    throw new Failure("design-review needs a run begun with --entry standalone");
  }
  if (kind === "decisions") {
    requireDecisionsStep(record);
  }
  const state = scope === undefined ? null : scopeState(workdirReview(workdir), scope);
  if (state !== null && state.round === 1 && (kind === "again" || kind === "respond")) {
    throw new Failure(`${kind} ${scope ?? ""} has no round file to name before round 1`);
  }
  const agent = agentOf(kind);
  const pair = agent === null ? null : pairOf(agent, kind, seat, record.level);
  const [model, effort] = pair ?? [null, null];
  const fallback = pair === null ? null : withFallback(pair[0], pair[1]).fallback;
  const { main, branch, progress, dirty } = gitFacts(wt, record.start);
  const values: (readonly [string, string])[] = [
    ["skills", SKILLS],
    ["plugin", PLUGIN],
    ["WT", wt],
    ["MAIN", main],
    ["branch", branch ?? "none"],
    ["WORKDIR", workdir],
    ["START", record.start],
    ["head", git(wt, ["rev-parse", "HEAD"]).trim()],
    ["progress", progress.length === 0 ? "none" : progress.join("\n")],
  ];
  if (scope !== undefined && state !== null) {
    values.push(
      ["scope", scope],
      ["round", String(state.round)],
      ["last", String(state.round - 1)],
    );
  }
  const files = runFiles(workdir);
  const holds: string[] = [];
  if (k !== null) {
    const tasks = files.plan === null ? null : planTasks(readFileSync(files.plan, "utf8"));
    values.push(["k", String(k)], ["prev", String(k - 1)]);
    holds.push("task");
    if (files.details.some((one) => basename(one) === `task-${k}.md`)) {
      holds.push("detailed");
    }
    if (tasks !== null && k === tasks.length) {
      holds.push("final");
    }
  }
  if (seat !== undefined) {
    values.push(["seat", seat]);
  }
  if (record.entry === "standalone") {
    values.push(["n", String(record.issue)]);
  }
  if (record.express) {
    holds.push("express");
  }
  if (record.decisions === "ask") {
    holds.push("ask");
  }
  if (kind === "design") {
    const stance = readCutStance(wt, record);
    holds.push(...(stance === "may" ? ["cut"] : stance === "after" ? ["after"] : []));
  }
  holds.push(files.notApproved === null ? "approved" : "capped");
  if (scope !== undefined && state !== null) {
    holds.push(scope, state.round === 1 ? "first" : "restart");
  }
  if (dirty) {
    holds.push("dirty");
  }
  const names = [
    kind,
    ...(kind === "work" && state !== null && state.round > 1 ? ["respond"] : []),
    "worktree-line",
  ];
  const parts = names.map((name) =>
    readFileSync(join(PROMPTS, `${name}.md`), "utf8").replace(/\n+$/u, ""),
  );
  const path = join(
    workdir,
    "prompts",
    `${[kind, ...[scope, seat].filter((w): w is string => w !== undefined && w !== "")].join("-")}.md`,
  );
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${render(parts.join("\n\n"), values, holds)}\n`);
  const scratch = SCRATCH_OF[kind];
  if (scratch !== undefined) {
    mkdirSync(join(workdir, "scratch", scratch), { recursive: true });
  }
  updatePhases(workdir, record, {
    kind: "prompt",
    promptKind: kind,
    scope: scope ?? null,
    round: state?.round ?? null,
  });
  return { kind, path, agent, model, effort, fallback };
};

const TREE_KINDS: readonly string[] = ["design", "design-review"];

const prompt = (wt: string, kind: string, scope: string | undefined): StatusObject => {
  const { path, agent, model, effort, fallback } = writePrompt(wt, kind, scope, undefined);
  return {
    status: "ok",
    path,
    agent,
    model,
    effort,
    fallback,
    ...(TREE_KINDS.includes(kind) ? { tree: splitLines(git(wt, ["status", "--porcelain"])) } : {}),
  };
};

const seatPrompts = (wt: string, scope: string): StatusObject => {
  requireScope(scope);
  const { workdir, record } = currentRun(wt);
  const state = scopeState(workdirReview(workdir), scope);
  const { progress, dirty, merging } = gitFacts(wt, record.start);
  const k = taskNumber(scope);
  if (k !== null && progress.length >= k) {
    stop(
      "committed",
      `HEAD of ${wt} holds a commit for ${scope} since the start ${record.start}: ${progress.join("; ")}`,
    );
  }
  if (scope === "merge" && !merging) {
    stop("committed", `no merge is in progress in ${wt}: MERGE_HEAD is gone`);
  }
  if (k !== null && !dirty) {
    stop("no-change", `the working tree of ${wt} holds no change against HEAD`);
  }
  if (state.round === 1 && !state.evidence) {
    const file = join(workdir, "review", `${scope}-evidence.md`);
    stop("no-evidence", `round 1 reads ${file}, which is missing`, { file });
  }
  const prompts = levelSeats(record.level)
    .filter((seat) => !state.seatFiles.includes(seat))
    .map((seat) => ({ ...writePrompt(wt, "seat", scope, seat), seat }));
  return { status: "ok", scope, round: state.round, prompts };
};

const record = (wt: string): StatusObject => {
  const { workdir, record: begunRecord } = currentRun(wt);
  const log = join(workdir, "log.md");
  const review = join(workdir, "review");
  if (!isFile(log)) {
    stop("no-log", `no log.md in ${workdir}`);
  }
  if (!isDirectory(review)) {
    stop("no-review", `no review/ in ${workdir}`);
  }
  const diff = join(workdir, "changes.diff");
  git(wt, ["diff", `--output=${diff}`, `origin/${begunRecord.base}...HEAD`]);
  const runRecord = updatePhases(workdir, begunRecord, { kind: "record" });
  const counts = recordCounts(workdirReview(workdir));
  const line = recordLine({
    level: runRecord.level,
    source: runRecord.source,
    designRunner: runRecord.designSession?.runner ?? "none",
    tasks: counts.tasks,
    rounds: counts.rounds,
    findings: counts.findings,
  });
  const phases = runRecord.phases
    .filter((entry): entry is ClosedPhase => entry.end !== null)
    .map(phaseLine);
  let lines = readFileSync(log, "utf8")
    .split("\n")
    .filter((one) => {
      const trimmed = one.replace(/\r$/u, "");
      return parseRecordLine(trimmed) === null && parsePhaseLine(trimmed) === null;
    });
  const head = prHead(runRecord);
  if (head.length > 0) {
    let first = 0;
    while (
      first < lines.length &&
      ((lines[first] ?? "").trim() === "" ||
        HEAD_LINE.test((lines[first] ?? "").replace(/\r$/u, "")))
    ) {
      first += 1;
    }
    lines = [...head, "", ...lines.slice(first)];
  }
  const tail = [...phases, line].join("\n");
  writeFileSync(log, `${lines.join("\n").replace(/[\r\n]+$/u, "")}\n\n${tail}\n`);
  return { status: "ok", line, phases, diff };
};

const decisions = (wt: string, pr: number): StatusObject => {
  const { workdir, record } = currentRun(wt);
  requireDecisionsStep(record);
  const path = join(workdir, DECISIONS);
  const kept = join(workdir, DECISIONS_RECORD);
  if (!isFile(path)) {
    stop("no-decisions", `no ${DECISIONS} in ${workdir}`);
  }
  const { reasons, entries } = decisionsIn(path);
  if (reasons.length > 0) {
    stop(
      "malformed",
      `${path} fails the lint: ${reasons.map(({ code, fix }) => `${code}: ${fix}`).join("; ")}`,
      { reasons },
    );
  }
  if (record.decisions === "pr") {
    const body =
      entries.length === 0
        ? "none"
        : rewriteBody(
            wt,
            pr,
            (text) => withRunDecisions(text, entries),
            (what, stderr) => stop("gh", `cannot ${what} pull request #${pr}: ${stderr.trim()}`),
          );
    writeFileSync(kept, "[]\n");
    return {
      status: "ok",
      filed: [],
      reported: entries.map((one) => one.title),
      body,
    };
  }
  let filed: readonly FiledIssue[] = isFile(kept)
    ? (JSON.parse(readFileSync(kept, "utf8")) as readonly FiledIssue[])
    : [];
  const done = new Set(filed.map((issue) => issue.title));
  const todo = entries.filter((one) => !done.has(one.title));
  if (todo.length > 0) {
    const created = run(
      [
        "gh",
        "label",
        "create",
        DECISION_LABEL.name,
        "--color",
        DECISION_LABEL.color,
        "--description",
        DECISION_LABEL.description,
      ],
      { cwd: wt },
    );
    if (created.code !== 0 && !created.stderr.includes("already exists")) {
      stop(
        "gh",
        `cannot create the label ${DECISION_LABEL.name}: ${created.stderr.trim()}; filed before: ${filedNames(filed)}`,
      );
    }
  }
  for (const one of todo) {
    const result = run(
      [
        "gh",
        "issue",
        "create",
        "--title",
        one.title,
        "--label",
        DECISION_LABEL.name,
        "--body-file",
        "-",
      ],
      { cwd: wt, input: decisionBody(one, pr) },
    );
    if (result.code !== 0) {
      stop(
        "gh",
        `cannot file ${one.title}: ${result.stderr.trim()}; filed before: ${filedNames(filed)}`,
      );
    }
    filed = [...filed, filedIssue(one, result.stdout)];
    writeFileSync(kept, `${JSON.stringify(filed)}\n`);
  }
  writeFileSync(kept, `${JSON.stringify(filed)}\n`);
  return {
    status: "ok",
    filed,
    reported: [],
    body:
      filed.length === 0
        ? "none"
        : rewriteBody(
            wt,
            pr,
            (text) => withDecisionSection(text, filed),
            (what, stderr) =>
              stop(
                "gh",
                `cannot ${what} pull request #${pr}: ${stderr.trim()}; filed: ${filedNames(filed)}`,
                { filed },
              ),
          ),
  };
};

const rewriteBody = (
  wt: string,
  pr: number,
  rewrite: (body: string) => string,
  failed: (what: string, stderr: string) => never,
): string => {
  const viewed = run(["gh", "pr", "view", String(pr), "--json", "body"], { cwd: wt });
  if (viewed.code !== 0) {
    return failed("read", viewed.stderr);
  }
  const { body } = JSON.parse(viewed.stdout) as { readonly body: string };
  const linked = rewrite(body);
  if (linked === body) {
    return "unchanged";
  }
  const edited = run(["gh", "pr", "edit", String(pr), "--body-file", "-"], {
    cwd: wt,
    input: linked,
  });
  if (edited.code !== 0) {
    return failed("edit", edited.stderr);
  }
  return "written";
};

const mergeRun = (wt: string, m: number, flags: Readonly<Record<string, string>>): StatusObject => {
  const start = performance.now();
  const { record } = currentRun(wt);
  if (record.entry !== "standalone") {
    throw new Failure("merge needs a run begun with --entry standalone");
  }
  const { main, branch } = gitFacts(wt, record.start);
  const read = readMerge(main, m, record.base);
  const head = field(read.pr, "headRefName");
  const base = field(read.pr, "baseRefName");
  if (head !== branch || base !== record.base) {
    stop(
      "not-the-pr",
      `#${m} goes from ${String(head)} into ${String(base)}, and the run is ${branch ?? "no branch"} into ${record.base}`,
      { pr: m },
    );
  }
  if (field(read.pr, "isDraft") === true) {
    stop("draft", `#${m} is a draft: review did not approve it, and it is not merged`, { pr: m });
  }
  const given = flags["--ceiling"];
  const method = mergeAfterChecks({
    main,
    m,
    base: record.base,
    read,
    wait: Number(flags["--wait"] ?? 300),
    ceiling: given === undefined ? null : Number(given),
    start,
  });
  return { status: "merged", pr: m, method };
};

const firstHeading = (path: string | null): string | null => {
  const line =
    path === null
      ? undefined
      : splitLines(readFileSync(path, "utf8")).find((one) => one.startsWith("# "));
  return line === undefined ? null : squeeze(line.slice(2)) || null;
};

const impossible = (wt: string, flags: ImpossibleFlags): StatusObject => {
  requireLiveWt(wt);
  const { workdir, record: runRecord } = currentRun(wt);
  const main = worktreeList(wt)[0]?.path ?? wt;
  const heading = firstHeading(runFiles(workdir).design);
  const named =
    runRecord.issue === null ? heading : squeeze(`#${runRecord.issue} ${heading ?? ""}`);
  const runner = runRecord.designSession?.runner ?? "none";
  const entry: ImpossibleEntry = {
    date: stampOf(new Date()).slice(0, 10),
    request: squeeze(flags.request ?? "") || named || "(no request)",
    level: runRecord.level,
    source: runRecord.source,
    runner,
    model: modelSignature(runRecord.level, runner),
    reason: flags.reason,
    check: squeeze(flags.check ?? "") || openSummary(workdirReview(workdir)),
    missing: expandMissing(flags.missing),
    report: `work-reports/${basename(workdir)}`,
  };
  return withCloneLock(main, (): StatusObject => {
    excludePaths(main, [`/${IMPOSSIBLE_FILE}`]);
    const path = join(main, IMPOSSIBLE_FILE);
    const upserted = upsertImpossibleEntry(isFile(path) ? readFileSync(path, "utf8") : "", entry);
    writeFileSync(path, upserted.text);
    return { status: "ok", path, action: upserted.action, entry };
  });
};

const PR_NUMBER = /^[1-9][0-9]*$/u;

const SECONDS = /^[0-9]+$/u;

const checked = (args: readonly string[]): void => {
  const [sub, , third] = args;
  const count = args.length;
  const ok = ((): boolean => {
    switch (sub) {
      case "run":
        return count === 4;
      case "close":
      case "lint":
      case "record":
      case "mentions":
        return count === 2;
      case "begin":
      case "impossible":
        return count >= 2;
      case "find":
        return count >= 3;
      case "status":
        return count === 2;
      case "design-session":
        return count === 3 || count === 4;
      case "verify":
        return (
          count >= 3 &&
          count % 2 === 1 &&
          args
            .slice(3)
            .every((word, i) => (i % 2 === 0 ? word === "--fallback" : SEAT_NAMES.includes(word)))
        );
      case "seats":
        return count === 3;
      case "round":
        return count === 4;
      case "prompt":
        switch (third) {
          case "report":
          case "design":
          case "design-review":
          case "decisions":
            return count === 3;
          case "work":
          case "again":
          case "respond":
          case "commit":
          case "detail":
            return count === 4;
          default:
            return false;
        }
      case "decisions":
        return count === 3 && PR_NUMBER.test(third ?? "");
      case "merge":
        return PR_NUMBER.test(third ?? "");
      default:
        return false;
    }
  })();
  if (!ok) {
    throw new UsageError("");
  }
  const path = args[1] ?? "";
  if (!path.startsWith("/")) {
    throw new Failure(`<WT> and <file> must be absolute paths: ${path}`);
  }
  const judgement = args[3] ?? "";
  if (sub === "round" && !judgement.startsWith("/")) {
    throw new Failure(`<judgement file> must be an absolute path: ${judgement}`);
  }
};

const dispatch = (args: readonly string[]): StatusObject => {
  const [sub = "", given = "", third, fourth] = args;
  const path = normPath(given);
  switch (sub) {
    case "run":
      return runProbe(path, third ?? "", fourth ?? "");
    case "close":
      return { status: "closed", removed: closeSeats(path) };
    case "begin": {
      const fields = beginFlags(args.slice(2));
      if (typeof fields === "string") {
        throw new UsageError(fields);
      }
      return begin(path, fields);
    }
    case "status":
      return status(path);
    case "design-session": {
      const session = designSessionArgs(args.slice(2));
      if (typeof session === "string") {
        throw new UsageError(session);
      }
      return designSession(path, session);
    }
    case "lint":
      return lint(path);
    case "find":
      return find(path, args.slice(2));
    case "mentions":
      return mentions(path);
    case "verify":
      return verify(path, third ?? "", args.slice(3));
    case "seats":
      return seatPrompts(path, third ?? "");
    case "round":
      return round(path, third ?? "", fourth ?? "");
    case "record":
      return record(path);
    case "prompt":
      return prompt(path, third ?? "", fourth);
    case "impossible": {
      const flags = impossibleFlags(args.slice(2));
      if (typeof flags === "string") {
        throw new UsageError(flags);
      }
      return impossible(path, flags);
    }
    case "merge": {
      const flags = mergeFlags(args.slice(3));
      if (flags === null || !Object.values(flags).every((value) => SECONDS.test(value))) {
        throw new UsageError("merge takes --wait <seconds> and --ceiling <seconds>, each once");
      }
      return mergeRun(path, Number(third), flags);
    }
    default:
      return decisions(path, Number(third));
  }
};

const main = (args: readonly string[]): string => {
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    return USAGE;
  }
  checked(args);
  return statusLine(dispatch(args));
};

export const flow = (args: readonly string[]): RunResult => ended("flow", USAGE, main, args);

entry(import.meta.url, "flow", USAGE, main);
