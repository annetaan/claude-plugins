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
  drawnEntry,
  figuresOf,
  filedIssue,
  filedNames,
  withDecisionSection,
  withRunDecisions,
  type DecisionEntry,
  type FiledIssue,
} from "./pure/decisions-file.ts";
import { missingIn, showsTheSame, withinLimit, type Figure } from "./pure/figures.ts";
import { drawFigures, publish } from "./decision-figures.ts";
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
    writeFileSync(kept, "[]\n");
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
          }).state,
  };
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
