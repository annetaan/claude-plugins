import { pause } from "../../../scripts/clock.ts";
import { run } from "../../../scripts/command.ts";
import { fetchBranch } from "../../../scripts/fetch.ts";
import { heldAlone } from "../../../scripts/pure/held-alone.ts";
import { field, isObject, parseJson, type JsonObject } from "../../../scripts/pure/json.ts";
import {
  checkList,
  mergeRules,
  settleDeadline,
  verdict,
  type Check,
  type MergeRules,
  type Verdict,
} from "./pure/pr-checks.ts";
import { splitLines } from "../../../scripts/pure/text.ts";
import { ceilingSeconds, jobTimeouts, type JobTimeout } from "./pure/workflow-timeouts.ts";
import { triggers } from "./pure/workflow-triggers.ts";
import { Failure, stop } from "../../../scripts/status.ts";

const repoView = (where: string): JsonObject => {
  const result = run(
    [
      "gh",
      "repo",
      "view",
      "--json",
      "nameWithOwner,squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed",
    ],
    { cwd: where },
  );
  if (result.code !== 0) {
    throw new Failure(`cannot read the repository: ${result.stderr.trim()}`);
  }
  const view = parseJson(result.stdout);
  if (!isObject(view)) {
    throw new Failure("cannot read the repository: unreadable output from gh repo view");
  }
  return view;
};

const nameWithOwner = (view: JsonObject): string => String(view["nameWithOwner"]);

const apiJson = (where: string, args: readonly string[]): unknown => {
  const result = run(["gh", "api", ...args], { cwd: where });
  return result.code === 0 ? (parseJson(result.stdout) ?? null) : null;
};

const CLASSIC_QUERY =
  "query($owner: String!, $name: String!, $q: String!) { repository(owner: $owner, name: $name) { " +
  "ref(qualifiedName: $q) { branchProtectionRule { requiresStatusChecks } } } }";

const rules = (repo: string, base: string, view: JsonObject, main: string): MergeRules => {
  const owner = repo.slice(0, repo.indexOf("/"));
  const name = repo.slice(repo.indexOf("/") + 1);
  const ruleset = apiJson(main, [`repos/${repo}/rules/branches/${base}`]);
  const branch = apiJson(main, [`repos/${repo}/branches/${base}`]);
  const q = apiJson(main, [
    "graphql",
    "-f",
    `owner=${owner}`,
    "-f",
    `name=${name}`,
    "-f",
    `q=refs/heads/${base}`,
    "-f",
    `query=${CLASSIC_QUERY}`,
  ]);
  const classic = isObject(q)
    ? field(field(field(q["data"], "repository"), "ref"), "branchProtectionRule")
    : undefined;
  return mergeRules({
    ruleset: Array.isArray(ruleset) ? ruleset : null,
    protected: isObject(branch) ? branch["protected"] : undefined,
    classic: isObject(classic) ? classic : null,
    view,
  });
};

const pullRequestWorkflows = (
  main: string,
  ref: string,
  base: string,
): readonly (readonly JobTimeout[])[] | null => {
  const listing = run([
    "git",
    "-C",
    main,
    "ls-tree",
    "--name-only",
    ref,
    "--",
    ".github/workflows/",
  ]);
  if (listing.code !== 0) {
    return null;
  }
  const workflows: (readonly JobTimeout[])[] = [];
  for (const path of splitLines(listing.stdout)) {
    if (!path.endsWith(".yml") && !path.endsWith(".yaml")) {
      continue;
    }
    const shown = run(["git", "-C", main, "show", `${ref}:${path}`]);
    if (shown.code !== 0) {
      return null;
    }
    if (triggers(shown.stdout, base)) {
      workflows.push(jobTimeouts(shown.stdout));
    }
  }
  return workflows;
};

const NO_CHECKS = "no checks reported on the";

type Registered = { readonly n: number | null; readonly error: string | null };

type CheckRows = { readonly rows: readonly unknown[] | null; readonly error: string | null };

const readChecks = (where: string, m: number, fields: string): CheckRows => {
  const result = run(["gh", "pr", "checks", String(m), "--json", fields], { cwd: where });
  const found = parseJson(result.stdout);
  if (Array.isArray(found)) {
    return { rows: found, error: null };
  }
  if ((result.stdout + result.stderr).includes(NO_CHECKS)) {
    return { rows: [], error: null };
  }
  if (result.code === 0) {
    return { rows: null, error: "unreadable output from gh pr checks" };
  }
  return {
    rows: null,
    error: result.stderr.trim() || result.stdout.trim() || `gh pr checks exited ${result.code}`,
  };
};

const registered = (where: string, m: number): Registered => {
  const { rows, error } = readChecks(where, m, "name");
  return { n: rows === null ? null : rows.length, error };
};

type Settled =
  | { readonly kind: "unreadable"; readonly error: string }
  | { readonly kind: Verdict; readonly checks: readonly Check[] };

const checksOn = (where: string, m: number): Settled => {
  const { rows, error } = readChecks(where, m, "name,bucket,link");
  const checks = checkList(rows);
  if (checks === null) {
    return { kind: "unreadable", error: error ?? "unreadable output from gh pr checks" };
  }
  return { kind: verdict(checks), checks };
};

const POLL_MS = Number(process.env["ANNETAAN_POLL_MS"] ?? 10_000);

const waitForChecks = (where: string, m: number, wait: number): Registered => {
  const deadline = performance.now() + wait * 1000;
  for (;;) {
    const found = registered(where, m);
    const left = deadline - performance.now();
    if ((found.n !== null && found.n > 0) || left <= 0) {
      return found;
    }
    pause(Math.min(POLL_MS, left));
  }
};

const settle = (where: string, m: number, deadline: number): Settled => {
  for (;;) {
    const found = checksOn(where, m);
    const left = deadline - performance.now();
    if (found.kind !== "pending" || left <= 0) {
      return found;
    }
    pause(Math.min(POLL_MS, left));
  }
};

const checkNames = (checks: readonly Check[], buckets: readonly string[]): string =>
  checks
    .filter((c) => buckets.includes(c.bucket))
    .map((c) => `${c.name} ${c.link}`.trim())
    .join(", ");

type MergeRead = {
  readonly view: JsonObject;
  readonly rules: MergeRules;
  readonly pr: unknown;
};

export const readMerge = (main: string, m: number, base: string): MergeRead => {
  const view = repoView(main);
  const found = rules(nameWithOwner(view), base, view, main);
  const read = run(
    [
      "gh",
      "pr",
      "view",
      String(m),
      "--json",
      "reviewDecision,mergeStateStatus,isDraft,headRefName,baseRefName,state",
    ],
    { cwd: main },
  );
  if (read.code !== 0) {
    throw new Failure(`cannot read #${m}: ${read.stderr.trim()}`);
  }
  return { view, rules: found, pr: parseJson(read.stdout) };
};

const readApi = <T>(main: string, path: string): T => {
  const result = run(["gh", "api", path], { cwd: main });
  if (result.code !== 0) {
    throw new Failure(`gh api ${path} failed: ${result.stderr.trim()}`);
  }
  return JSON.parse(result.stdout) as T;
};

const lostIssue = (main: string, repo: string, n: number): "closed" | "not-driven" | null => {
  const { login } = readApi<{ readonly login: string }>(main, "user");
  const issue = readApi<{
    readonly state: "open" | "closed";
    readonly assignees: readonly { readonly login: string }[];
    readonly labels: readonly { readonly name: string }[];
  }>(main, `repos/${repo}/issues/${n}`);
  if (issue.state === "closed") {
    return "closed";
  }
  const held = heldAlone(
    {
      assignees: issue.assignees.map((assignee) => assignee.login),
      labels: issue.labels.map((label) => label.name),
    },
    login,
  );
  return held ? null : "not-driven";
};

const alreadyMerged = (main: string, m: number): boolean => {
  const read = run(["gh", "pr", "view", String(m), "--json", "state"], { cwd: main });
  return read.code === 0 && field(parseJson(read.stdout), "state") === "MERGED";
};

type MergeTarget = {
  readonly main: string;
  readonly m: number;
  readonly base: string;
  readonly read: MergeRead;
  readonly wait: number;
  readonly ceiling: number | null;
  readonly start: number;
  readonly drivenIssue: number | null;
};

export const mergeAfterChecks = (target: MergeTarget): string => {
  const { main, m, base, read, wait, ceiling, start, drivenIssue } = target;
  const { view, rules: found, pr } = read;
  const head = String(field(pr, "headRefName"));
  const decision = field(pr, "reviewDecision");
  if (decision === "REVIEW_REQUIRED" || decision === "CHANGES_REQUESTED") {
    stop("review", `#${m} has review decision ${decision}`, { pr: m });
  }
  if (field(pr, "mergeStateStatus") === "DIRTY") {
    stop("conflict", `#${m} conflicts with ${base}`, { pr: m });
  }
  const method = found.mergeMethod;
  if (method === null) {
    return stop(
      "no-merge-method",
      `the rules on ${base} leave no merge method that ${nameWithOwner(view)} allows`,
      { pr: m },
    );
  }
  if (fetchBranch(main, head).code !== 0) {
    stop("checks-unreadable", `cannot fetch ${head} from origin to read its workflows`, { pr: m });
  }
  const workflows = pullRequestWorkflows(main, `origin/${head}`, base);
  if (workflows === null) {
    return stop("checks-unreadable", `cannot read the workflows on origin/${head}`, { pr: m });
  }
  if (found.requiredChecks !== "no" || workflows.length > 0) {
    const checks = waitForChecks(main, m, wait);
    if (checks.n === null) {
      stop("checks-unreadable", `cannot read the checks on #${m}: ${checks.error ?? ""}`, {
        pr: m,
      });
    }
    if (checks.n === 0 && found.requiredChecks === "yes") {
      stop(
        "no-checks",
        `${base} requires a check, and none registered on #${m} within ${wait} seconds`,
        { pr: m },
      );
    }
  }
  const settleStart = performance.now();
  const settled = settle(
    main,
    m,
    settleDeadline({
      start,
      settleStart,
      ceilingSeconds: ceiling ?? ceilingSeconds(workflows),
      driverMs: process.env["CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS"],
    }),
  );
  if (settled.kind === "unreadable") {
    stop("checks-unreadable", `cannot read the checks on #${m}: ${settled.error}`, { pr: m });
  } else if (settled.kind === "fail") {
    stop(
      "checks-failed",
      `checks failed on #${m}: ${checkNames(settled.checks, ["fail", "cancel"])}`,
      { pr: m },
    );
  } else if (settled.kind === "pending") {
    stop(
      "checks-timeout",
      `checks on #${m} still pending after ${Math.round((performance.now() - settleStart) / 60_000)} minutes: ${checkNames(settled.checks, ["pending"])}`,
      { pr: m },
    );
  }
  const lost = drivenIssue === null ? null : lostIssue(main, nameWithOwner(view), drivenIssue);
  if (lost === "closed" && !alreadyMerged(main, m)) {
    stop("closed", `#${drivenIssue} is closed, so this run merges nothing; #${m} stays as it is`, {
      pr: m,
    });
  }
  if (lost === "not-driven") {
    stop(
      "not-driven",
      `#${drivenIssue} is no longer held by the drive that started this run; #${m} stays open, and a person who took the run over merges it`,
      { pr: m },
    );
  }
  const merged = run(["gh", "pr", "merge", String(m), `--${method}`], { cwd: main });
  if (merged.code !== 0) {
    const again = run(["gh", "pr", "view", String(m), "--json", "mergeStateStatus"], { cwd: main });
    if (again.code === 0 && field(parseJson(again.stdout), "mergeStateStatus") === "DIRTY") {
      stop("conflict", `#${m} conflicts with ${base}`, { pr: m });
    }
    stop("merge-failed", `cannot merge #${m}: ${merged.stderr.trim()}`, { pr: m });
  }
  return method;
};
