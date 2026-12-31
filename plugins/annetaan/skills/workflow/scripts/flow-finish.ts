import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, run } from "../../../scripts/command.ts";
import { isFile } from "../../../scripts/fs.ts";
import { ensureLabel } from "../../../scripts/labels.ts";
import { stop, type StatusObject } from "../../../scripts/status.ts";
import {
  DECISIONS,
  DECISIONS_RECORD,
  decisionBody,
  drawnEntry,
  figuresOf,
  filedIssue,
  filedNames,
  withDecisionSection,
  withRunDecisions,
  type DecisionEntry,
  type DecisionsRecord,
  type FiledIssue,
} from "../../../scripts/pure/decisions-file.ts";
import {
  missingIn,
  showsTheSame,
  withinLimit,
  type Figure,
} from "../../../scripts/pure/figures.ts";
import { drawFigures, publish } from "../../../scripts/decision-figures.ts";
import { mergeAfterChecks, readMerge } from "./pr-merge.ts";
import { field } from "../../../scripts/pure/json.ts";
import { isAuto, runPull, type ListedPull } from "../../../scripts/pure/run-record.ts";
import {
  currentRun,
  requireIssueRun,
  requireDelivery,
  gitFacts,
  decisionsIn,
  keptDecisions,
} from "../../../scripts/flow-run.ts";

export const pullRequest = (wt: string): StatusObject => {
  const { workdir, record: begunRecord } = currentRun(wt);
  const runRecord = requireIssueRun(begunRecord, "pull-request");
  const { branch, commit } = gitFacts(wt, runRecord.start);
  if (branch === null) {
    return stop("no-pull-request", `${wt} is on no branch`);
  }
  const { base } = runRecord;
  const fields = "number,url,state,headRefOid,isCrossRepository";
  const listed = run(
    ["gh", "pr", "list", "--head", branch, "--base", base, "--state", "all", "--json", fields],
    { cwd: wt },
  );
  if (listed.code !== 0) {
    return stop(
      "gh",
      `cannot list the pull requests of ${branch} into ${base}: ${listed.stderr.trim()}`,
    );
  }
  const found = runPull(JSON.parse(listed.stdout) as readonly ListedPull[], commit);
  if (found === null) {
    return stop("no-pull-request", `no pull request of this run goes from ${branch} into ${base}`);
  }
  const { number, url } = found;
  writeFileSync(
    join(workdir, "run.json"),
    `${JSON.stringify({ ...runRecord, pullRequest: { number, commit } })}\n`,
  );
  return { status: "ok", number, url };
};

export const decisions = (wt: string, pr: number): StatusObject => {
  const { workdir, record } = currentRun(wt);
  const delivery = requireDelivery(record);
  const commit = git(wt, ["rev-parse", "HEAD"]).trim();
  const path = join(workdir, DECISIONS);
  const keep = (kept: DecisionsRecord): void => {
    writeFileSync(join(workdir, DECISIONS_RECORD), `${JSON.stringify(kept)}\n`);
  };
  const earlier = keptDecisions(workdir);
  if (earlier !== null) {
    keep({ ...earlier, delivered: null });
  }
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
    const { body, figures, state } =
      entries.length === 0
        ? NOT_WRITTEN
        : rewriteBody({
            wt,
            workdir,
            pr,
            figures: drawFigures(workdir, entries.flatMap(figuresOf)),
            rewrite: (text, drawn) =>
              withRunDecisions(
                text,
                entries.map((one) => drawnEntry(one, drawn, pr)),
              ),
            failed: (what, stderr) =>
              stop("gh", `cannot ${what} pull request #${pr}: ${stderr.trim()}`),
          });
    keep({ delivered: commit, filed: [] });
    return {
      status: "ok",
      filed: [],
      reported: entries.map((one) => ({
        title: one.title,
        missing: missingIn(figuresFor(one, figures), body),
      })),
      body: state,
    };
  }
  let filed: readonly FiledIssue[] = earlier?.filed ?? [];
  const done = new Set(filed.map((issue) => issue.title));
  const todo = entries.filter((one) => !done.has(one.title));
  if (todo.length > 0) {
    const error = ensureLabel("decision", wt);
    if (error !== null) {
      stop("gh", `cannot create the label decision: ${error}; filed before: ${filedNames(filed)}`);
    }
  }
  const figures = drawFigures(workdir, todo.flatMap(figuresOf));
  for (const one of todo) {
    const published = publish({
      wt,
      workdir,
      kind: "issue",
      args: ["create", "--title", one.title, "--label", "decision"],
      figures: figuresFor(one, figures),
      write: (drawn) => withinLimit(decisionBody(drawnEntry(one, drawn, null), pr)),
    });
    if ("failure" in published) {
      return stop(
        "gh",
        `cannot file ${one.title}: ${published.failure}; filed before: ${filedNames(filed)}`,
      );
    }
    filed = [
      ...filed,
      filedIssue(one, published.stdout, missingIn(published.figures, published.body)),
    ];
    keep({ delivered: null, filed });
  }
  const { state } =
    filed.length === 0
      ? NOT_WRITTEN
      : rewriteBody({
          wt,
          workdir,
          pr,
          figures: [],
          rewrite: (text) => withDecisionSection(text, filed),
          failed: (what, stderr) =>
            stop(
              "gh",
              `cannot ${what} pull request #${pr}: ${stderr.trim()}; filed: ${filedNames(filed)}`,
              { filed },
            ),
        });
  keep({ delivered: commit, filed });
  return { status: "ok", filed, reported: [], body: state };
};

type Rewritten = {
  readonly state: "written" | "unchanged" | "none";
  readonly figures: readonly Figure[];
  readonly body: string;
};

const NOT_WRITTEN: Rewritten = { state: "none", figures: [], body: "" };

const figuresFor = (entry: DecisionEntry, figures: readonly Figure[]): readonly Figure[] => {
  const names = figuresOf(entry).map(({ name }) => name);
  return figures.filter(({ name }) => names.includes(name));
};

const rewriteBody = ({
  wt,
  workdir,
  pr,
  figures,
  rewrite,
  failed,
}: {
  readonly wt: string;
  readonly workdir: string;
  readonly pr: number;
  readonly figures: readonly Figure[];
  readonly rewrite: (body: string, figures: readonly Figure[]) => string;
  readonly failed: (what: string, stderr: string) => never;
}): Rewritten => {
  const viewed = run(["gh", "pr", "view", String(pr), "--json", "body"], { cwd: wt });
  if (viewed.code !== 0) {
    return failed("read", viewed.stderr);
  }
  const { body } = JSON.parse(viewed.stdout) as { readonly body: string };
  const write = (drawn: readonly Figure[]): string => withinLimit(rewrite(body, drawn));
  if (showsTheSame(write(figures), body)) {
    return { state: "unchanged", figures, body };
  }
  const published = publish({
    wt,
    workdir,
    kind: "pr",
    args: ["edit", String(pr)],
    figures,
    write,
  });
  return "failure" in published
    ? failed("edit", published.failure)
    : { state: "written", figures: published.figures, body: published.body };
};

export const mergeRun = (
  wt: string,
  m: number,
  wait: number,
  ceiling: number | null,
): StatusObject => {
  const start = performance.now();
  const record = requireIssueRun(currentRun(wt).record, "merge");
  if (!isAuto(record.mode)) {
    stop("not-auto", `the run began without auto, so #${m} is not merged`, { pr: m });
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
