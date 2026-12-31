import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { git, run } from "../../../scripts/command.ts";
import { cutStanceOf, readCutMark, type CutStance } from "../../../scripts/pure/cut.ts";
import { splitLines } from "../../../scripts/pure/text.ts";
import { Failure, stop, type StatusObject } from "../../../scripts/status.ts";
import {
  AGENTS,
  LEVEL_SEATS,
  WIDENING_MODEL,
  levelSeats,
  withFallback,
  type Level,
  type ModelEffort,
} from "../../../scripts/pure/agent-table.ts";
import {
  approachFile,
  approachStep,
  dashed,
  FORK_FILE,
  OPTIONS_FILE,
  type ApproachCall,
} from "../../../scripts/pure/approaches.ts";
import type { Runner } from "../../../scripts/pure/settings-file.ts";
import {
  PROMPT_KINDS,
  type PromptCall,
  type PromptKind,
  type ScopedCall,
} from "./pure/prompt-kinds.ts";
import { render } from "./pure/prompt-template.ts";
import { DRAWING_RULES } from "../../../scripts/pure/page.ts";
import type { PhaseStep } from "../../../scripts/pure/phases.ts";
import {
  planTasks,
  scopeState,
  taskNumber,
  type Scope,
  type ScopeState,
} from "../../../scripts/pure/review-file.ts";
import { isAuto, type IssueRun } from "../../../scripts/pure/run-record.ts";
import {
  currentRun,
  requireIssueRun,
  requireDelivery,
  updatePhases,
  approachFiles,
  gitFacts,
  runFiles,
  workdirReview,
} from "../../../scripts/flow-run.ts";

const WORKFLOW = dirname(import.meta.dirname);

const PROMPTS = join(WORKFLOW, "prompts");

const SKILLS = dirname(WORKFLOW);

const PLUGIN = dirname(SKILLS);

const pairOf = (call: PromptCall, level: Level): ModelEffort | null => {
  const { agent } = PROMPT_KINDS[call.kind];
  if (agent === null) {
    return null;
  }
  if (agent !== "workflow-reviewer") {
    return AGENTS[agent][level];
  }
  const seat = "seat" in call ? call.seat : "a";
  const pair = LEVEL_SEATS[level][seat];
  if (pair === undefined) {
    throw new Failure(`level ${level} runs no seat ${seat}`);
  }
  return pair;
};

type PromptEntry = {
  readonly kind: PromptKind;
  readonly path: string;
  readonly agent: string | null;
  readonly model: string | null;
  readonly effort: string | null;
  readonly fallback: { readonly model: string; readonly effort: string } | null;
};

type IssueView = {
  readonly labels: readonly { readonly name: string }[];
  readonly comments: readonly { readonly body: string }[];
};

const readCutStance = (wt: string, record: IssueRun): CutStance => {
  const n = String(record.issue);
  const read = run(["gh", "issue", "view", n, "--json", "labels,comments"], { cwd: wt });
  if (read.code !== 0) {
    throw new Failure(`gh issue view ${n} failed: ${read.stderr.trim()}`);
  }
  const issue = JSON.parse(read.stdout) as IssueView;
  return cutStanceOf({
    mode: record.mode,
    planned: issue.labels.some(({ name }) => name === "planned"),
    marked: issue.comments.some(({ body }) => readCutMark(body) !== null),
  });
};

const scopedTurn = (
  workdir: string,
  call: ScopedCall,
): { readonly state: ScopeState; readonly step: PhaseStep } => {
  const { afterRound, phase } = PROMPT_KINDS[call.kind];
  const state = scopeState(workdirReview(workdir), call.scope);
  if (afterRound && state.round === 1) {
    throw new Failure(`${call.kind} ${call.scope} has no round file to name before round 1`);
  }
  return { state, step: phase(call.scope, state.round) };
};

const isApproachCall = (call: PromptCall): call is ApproachCall =>
  PROMPT_KINDS[call.kind].takes === "approach";

const promptName = (call: PromptCall): string =>
  [
    call.kind,
    ...("scope" in call ? [call.scope] : []),
    ...("seat" in call ? [call.seat] : []),
    ...("runner" in call ? [call.runner] : []),
    ...("option" in call ? [dashed(call.option)] : []),
  ].join("-");

export const writePrompt = (wt: string, call: PromptCall): PromptEntry => {
  const { workdir, record } = currentRun(wt);
  const { kind } = call;
  const { needs, agent, scratch } = PROMPT_KINDS[kind];
  if (needs === "decisions") {
    requireDelivery(record);
  }
  const issueRun = needs === "issue run" ? requireIssueRun(record, kind) : null;
  const stance = kind === "design" && issueRun !== null ? readCutStance(wt, issueRun) : null;
  const { state, step } =
    "scope" in call
      ? scopedTurn(workdir, call)
      : { state: null, step: PROMPT_KINDS[call.kind].phase };
  const k = state === null ? null : taskNumber(state.scope);
  const pair = pairOf(call, record.level);
  const [model, effort] = pair ?? [null, null];
  const fallback = pair === null ? null : withFallback(pair[0], pair[1]).fallback;
  const { main, branch, commit, progress, dirty } = gitFacts(wt, record.start);
  const values: (readonly [string, string])[] = [
    ["skills", SKILLS],
    ["plugin", PLUGIN],
    ["WT", wt],
    ["MAIN", main],
    ["branch", branch ?? "none"],
    ["WORKDIR", workdir],
    ["START", record.start],
    ["head", commit],
    ["progress", progress.length === 0 ? "none" : progress.join("\n")],
    ["drawing rules", DRAWING_RULES],
  ];
  if (state !== null) {
    values.push(
      ["scope", state.scope],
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
  if ("seat" in call) {
    values.push(["seat", call.seat]);
  }
  if (isApproachCall(call)) {
    values.push(["write", join(workdir, approachFile(call))]);
  }
  if ("option" in call) {
    values.push(["option", call.option]);
  }
  if (record.entry === "issue") {
    values.push(["n", String(record.issue)]);
    if (record.pullRequest !== null) {
      values.push(
        ["pull", String(record.pullRequest.number)],
        ["pull commit", record.pullRequest.commit],
      );
      holds.push("recorded");
    }
  }
  if (isAuto(record.mode)) {
    holds.push("auto");
  }
  if (record.mode === "ask") {
    holds.push("ask");
  }
  holds.push(...(stance === "may" ? ["cut"] : stance === "after" ? ["after"] : []));
  holds.push(files.notApproved === null ? "approved" : "capped");
  if (state !== null) {
    holds.push(state.scope, state.round === 1 ? "first" : "restart");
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
  const path = join(workdir, "prompts", `${promptName(call)}.md`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${render(parts.join("\n\n"), values, holds)}\n`);
  if (scratch !== null) {
    mkdirSync(join(workdir, "scratch", scratch), { recursive: true });
  }
  updatePhases(workdir, record, { kind: "prompt", step });
  return { kind, path, agent, model, effort, fallback };
};

export const prompt = (wt: string, call: PromptCall): StatusObject => {
  const { path, agent, model, effort, fallback } = writePrompt(wt, call);
  return {
    status: "ok",
    path,
    agent,
    model,
    effort,
    fallback,
    ...(PROMPT_KINDS[call.kind].tree
      ? { tree: splitLines(git(wt, ["status", "--porcelain"])) }
      : {}),
  };
};

export const seatPrompts = (wt: string, scope: Scope): StatusObject => {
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
    .map((seat) => ({ ...writePrompt(wt, { kind: "seat", scope, seat }), seat }));
  return { status: "ok", scope, round: state.round, prompts };
};

type ApproachEntry = PromptEntry & { readonly runner: Runner; readonly write: string };

const approachPrompt = (wt: string, workdir: string, call: ApproachCall): ApproachEntry => {
  const entry = writePrompt(wt, call);
  const write = join(workdir, approachFile(call));
  return call.kind === "widen" && call.runner === "agy"
    ? {
        ...entry,
        agent: null,
        model: WIDENING_MODEL,
        effort: null,
        fallback: null,
        runner: "agy",
        write,
      }
    : { ...entry, runner: "claude", write };
};

export const approaches = (wt: string): StatusObject => {
  const { workdir, record } = currentRun(wt);
  requireIssueRun(record, "approaches");
  const files = approachFiles(workdir);
  if (files[FORK_FILE] === undefined) {
    stop("no-fork", `no ${FORK_FILE} in ${workdir}: the design session named no fork`);
  }
  const found = approachStep(files);
  if (found.step === "malformed") {
    const { reasons } = found;
    return stop(
      "malformed",
      `${join(workdir, OPTIONS_FILE)} fails the lint: ${reasons.map(({ code, fix }) => `${code}: ${fix}`).join("; ")}`,
      { reasons },
    );
  }
  const { step, calls } = found;
  if (step === "settle") {
    updatePhases(workdir, record, {
      kind: "prompt",
      step: { close: { phase: "approaches" }, open: null },
    });
  }
  return { status: "ok", step, prompts: calls.map((call) => approachPrompt(wt, workdir, call)) };
};
