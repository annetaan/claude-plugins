import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "./command.ts";
import { isFile } from "./fs.ts";
import { ensureLabel } from "./labels.ts";
import { stop, type StatusObject } from "./status.ts";
import {
  DECISIONS,
  DECISIONS_RECORD,
  decisionBody,
  filedIssue,
  filedNames,
  withDecisionSection,
  withRunDecisions,
  type FiledIssue,
} from "./pure/decisions-file.ts";
import { mergeAfterChecks, readMerge } from "./pr-merge.ts";
import { field } from "./pure/json.ts";
import { currentRun, requireIssueRun, requireDelivery, gitFacts, decisionsIn } from "./flow-run.ts";

export const decisions = (wt: string, pr: number): StatusObject => {
  const { workdir, record } = currentRun(wt);
  const delivery = requireDelivery(record);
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
  if (delivery === "pr") {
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
    const error = ensureLabel("decision", wt);
    if (error !== null) {
      stop("gh", `cannot create the label decision: ${error}; filed before: ${filedNames(filed)}`);
    }
  }
  for (const one of todo) {
    const result = run(
      ["gh", "issue", "create", "--title", one.title, "--label", "decision", "--body-file", "-"],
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

export const mergeRun = (
  wt: string,
  m: number,
  wait: number,
  ceiling: number | null,
): StatusObject => {
  const start = performance.now();
  const record = requireIssueRun(currentRun(wt).record, "merge");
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
  const method = mergeAfterChecks({
    main,
    m,
    base: record.base,
    read,
    wait,
    ceiling,
    start,
    drivenIssue: record.mode === "driven" ? record.issue : null,
  });
  return { status: "ok", pr: m, method };
};
