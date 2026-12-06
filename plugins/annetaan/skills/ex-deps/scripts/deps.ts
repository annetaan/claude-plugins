import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "../../../scripts/command.ts";
import { fetchBranch } from "../../../scripts/fetch.ts";
import { DEPS_RECORD } from "../../../scripts/pure/comment-markers.ts";
import { squeeze } from "../../../scripts/pure/text.ts";
import { Failure, UsageError, entry } from "../../../scripts/status.ts";
import {
  derive,
  type Edge,
  type GraphIssue,
  type Judgement,
  mergeJudgement,
} from "./pure/graph.ts";
import { type DepsRecord, fingerprintOf, parseRecord, renderRecord } from "./pure/record.ts";
import { parseSettings, SETTINGS_PATH } from "./pure/settings.ts";

const USAGE = `usage: deps.sh read --out <dir>     read the open issues for the judge, and write <dir>/issues.json
       deps.sh apply --out <dir>    derive the blocked-by edges from the records and <dir>/judgement.json, and
                                    write them and the records

Run both from inside a clone. Each prints one JSON object and exits 0 on ok and on stop. Exit 1 is a usage error or
an unexpected failure, with "deps: <message>" on stderr.

The set: the open issues, except those labelled decision or ask, the sub-issues of a parent labelled project, and
those with a label exclude-labels names in ${SETTINGS_PATH} on origin's default branch. A hold is an open issue
labelled ask or decision, or with an excluded label: an issue it blocks, directly or through open blockers, waits on
the user.

read fetches origin's default branch, reads ${SETTINGS_PATH} there and the open issues on GitHub, creates the label
        ask when the repository lacks it, and writes <dir>/issues.json:
        {"ref","sha","issues":[{"number","title","url","body","labels","project","underway","subIssues":
        [{"number","title","body"}],"fingerprint","stale","record":{"files","needs":[{"number","why"}]}|null}]}
        underway: labelled doing, or a parent labelled project whose base branch pj/<n> is on origin. stale: no
        record, or its Judged: line differs from fingerprint. It prints
        {"status":"ok","ref","sha","excludeLabels","set","stale","file"}.
apply reads GitHub again, ${SETTINGS_PATH} at the sha of issues.json, and <dir>/judgement.json when it is there:
        {"issues":[{"number","fingerprint","files","needs":[{"number","why"}],"neededBy":[{"number","why"}]}]}
        It writes the edges, then the record, per blocked issue, and prints
        {"status":"ok","added","removed","keptOff","held","unordered","waitsOnYou","stale","records"}.
Stops, each writing nothing: {"status":"stop","reason":"settings","problems"} when ${SETTINGS_PATH} does not parse,
{"status":"stop","reason":"judgement","problems"} when the judgement misses a stale issue, names a number outside the
set or does not parse, and {"status":"stop","reason":"cycle","cycle"} when the needs close a cycle with the edges
on GitHub.
`;

const ASK_DESCRIPTION =
  "A decision only you can make. The issues it blocks wait until you close it.";

const HOLD_LABELS: readonly string[] = ["ask", "decision"];

const ISSUES_QUERY = `query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){
  label(name:"ask"){name}
  refs(refPrefix:"refs/heads/pj/",first:100){nodes{name}}
  issues(states:OPEN,first:50,after:$after,orderBy:{field:CREATED_AT,direction:ASC}){
    pageInfo{hasNextPage endCursor}
    nodes{number title url body
      labels(first:50){nodes{name}}
      parent{number labels(first:50){nodes{name}}}
      subIssues(first:100){nodes{number title body state}}
      blockedBy(first:50){nodes{number state}}
      comments(last:100){nodes{databaseId body}}}}}}`;

type Names = { readonly nodes: readonly { readonly name: string }[] };

type IssueNode = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly body: string | null;
  readonly labels: Names;
  readonly parent: { readonly number: number; readonly labels: Names } | null;
  readonly subIssues: {
    readonly nodes: readonly {
      readonly number: number;
      readonly title: string;
      readonly body: string | null;
      readonly state: string;
    }[];
  };
  readonly blockedBy: {
    readonly nodes: readonly { readonly number: number; readonly state: string }[];
  };
  readonly comments: {
    readonly nodes: readonly { readonly databaseId: number; readonly body: string | null }[];
  };
};

type Page = {
  readonly label: { readonly name: string } | null;
  readonly refs: Names;
  readonly issues: {
    readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
    readonly nodes: readonly IssueNode[];
  };
};

type Issue = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly project: boolean;
  readonly started: boolean;
  readonly underway: boolean;
  readonly inSet: boolean;
  readonly hold: boolean;
  readonly subIssues: readonly {
    readonly number: number;
    readonly title: string;
    readonly body: string;
  }[];
  readonly fingerprint: string;
  readonly blockedBy: readonly number[];
  readonly comment: { readonly id: number; readonly body: string } | null;
  readonly record: DepsRecord | null;
};

type GithubState = {
  readonly askExists: boolean;
  readonly issues: readonly Issue[];
};

const printed = (value: unknown): string => `${JSON.stringify(value)}\n`;

const runOk = (argv: readonly string[], input?: string): string => {
  const result = run(argv, input === undefined ? {} : { input });
  if (result.code !== 0) {
    throw new Failure(`${argv.slice(0, 3).join(" ")}: ${result.stderr.trim()}`);
  }
  return result.stdout;
};

const repo = (): string =>
  (
    JSON.parse(runOk(["gh", "repo", "view", "--json", "nameWithOwner"])) as {
      readonly nameWithOwner: string;
    }
  ).nameWithOwner;

const page = (full: string, after: string | null): Page => {
  const slash = full.indexOf("/");
  const argv = [
    "gh",
    "api",
    "graphql",
    "-f",
    `query=${ISSUES_QUERY}`,
    "-f",
    `owner=${full.slice(0, slash)}`,
    "-f",
    `name=${full.slice(slash + 1)}`,
    ...(after === null ? [] : ["-f", `after=${after}`]),
  ];
  const parsed = JSON.parse(runOk(argv)) as {
    readonly data?: { readonly repository?: Page | null } | null;
  };
  const found = parsed.data?.repository ?? null;
  if (found === null) {
    throw new Failure(`cannot read the issues of ${full}`);
  }
  return found;
};

const readGithub = (full: string, excludeLabels: readonly string[]): GithubState => {
  const nodes: IssueNode[] = [];
  let first: Page | null = null;
  let after: string | null = null;
  for (;;) {
    const got: Page = page(full, after);
    first ??= got;
    nodes.push(...got.issues.nodes);
    if (!got.issues.pageInfo.hasNextPage) {
      break;
    }
    after = got.issues.pageInfo.endCursor;
  }
  const refs = new Set((first?.refs.nodes ?? []).map((ref) => ref.name));
  const issues = nodes.map((node): Issue => {
    const labels = node.labels.nodes.map((label) => label.name);
    const project = labels.includes("project");
    const started = project && refs.has(String(node.number));
    const hold = labels.some(
      (label) => HOLD_LABELS.includes(label) || excludeLabels.includes(label),
    );
    const inProject = node.parent?.labels.nodes.some((label) => label.name === "project") === true;
    const subIssues = project
      ? node.subIssues.nodes
          .filter((sub) => sub.state === "OPEN")
          .map((sub) => ({ number: sub.number, title: sub.title, body: sub.body ?? "" }))
      : [];
    const comment =
      node.comments.nodes
        .filter((c) => (c.body ?? "").startsWith(DEPS_RECORD))
        .map((c) => ({ id: c.databaseId, body: c.body ?? "" }))
        .at(-1) ?? null;
    return {
      number: node.number,
      title: node.title,
      url: node.url,
      body: node.body ?? "",
      labels,
      project,
      started,
      underway: started || labels.includes("doing"),
      inSet: !hold && !inProject,
      hold,
      subIssues,
      fingerprint: fingerprintOf({ title: node.title, body: node.body, subIssues }),
      blockedBy: node.blockedBy.nodes.filter((b) => b.state === "OPEN").map((b) => b.number),
      comment,
      record: comment === null ? null : parseRecord(comment.body),
    };
  });
  return { askExists: first?.label !== null && first?.label !== undefined, issues };
};

const topLevel = (): string => {
  const top = run(["git", "rev-parse", "--show-toplevel"]);
  if (top.code !== 0) {
    throw new Failure("run deps.sh inside a clone");
  }
  return top.stdout.trim();
};

const DEFAULT_HEAD = /^ref: refs\/heads\/(\S+)\tHEAD$/mu;

const settingsAt = (top: string, ref: string): string | null => {
  const shown = run(["git", "-C", top, "show", `${ref}:${SETTINGS_PATH}`]);
  return shown.code === 0 ? shown.stdout : null;
};

const outDir = (args: readonly string[]): string => {
  const [flag, dir] = args;
  if (args.length !== 2 || flag !== "--out" || dir === undefined || dir === "") {
    throw new UsageError("give --out <dir>");
  }
  return dir;
};

const read = (args: readonly string[]): string => {
  const out = outDir(args);
  const top = topLevel();
  const listed = run(["git", "-C", top, "ls-remote", "--symref", "origin", "HEAD"]);
  const branch = listed.code === 0 ? DEFAULT_HEAD.exec(listed.stdout)?.[1] : undefined;
  if (branch === undefined) {
    throw new Failure(`cannot tell origin's default branch: ${listed.stderr.trim()}`);
  }
  const fetched = fetchBranch(top, branch);
  if (fetched.code !== 0) {
    throw new Failure(`cannot fetch ${branch} from origin: ${fetched.stderr.trim()}`);
  }
  const ref = `origin/${branch}`;
  const sha = runOk(["git", "-C", top, "rev-parse", ref]).trim();
  const settings = parseSettings(settingsAt(top, sha));
  if ("problems" in settings) {
    return printed({ status: "stop", reason: "settings", problems: settings.problems });
  }
  const github = readGithub(repo(), settings.excludeLabels);
  if (!github.askExists) {
    runOk(["gh", "label", "create", "ask", "--color", "d93f0b", "--description", ASK_DESCRIPTION]);
  }
  const set = github.issues.filter((issue) => issue.inSet);
  const isStale = (issue: Issue): boolean => issue.record?.fingerprint !== issue.fingerprint;
  mkdirSync(out, { recursive: true });
  const file = join(out, "issues.json");
  writeFileSync(
    file,
    `${JSON.stringify(
      {
        ref,
        sha,
        issues: set.map((issue) => ({
          number: issue.number,
          title: issue.title,
          url: issue.url,
          body: issue.body,
          labels: issue.labels,
          project: issue.project,
          underway: issue.underway,
          subIssues: issue.subIssues,
          fingerprint: issue.fingerprint,
          stale: isStale(issue),
          record:
            issue.record === null ? null : { files: issue.record.files, needs: issue.record.needs },
        })),
      },
      null,
      1,
    )}\n`,
  );
  return printed({
    status: "ok",
    ref,
    sha,
    excludeLabels: settings.excludeLabels,
    set: set.map((issue) => issue.number),
    stale: set.filter(isStale).map((issue) => issue.number),
    file,
  });
};

type ReadFile = {
  readonly sha: string;
  readonly issues: readonly {
    readonly number: number;
    readonly fingerprint: string;
    readonly stale: boolean;
  }[];
};

const isNeedList = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.every(
    (need: unknown) =>
      typeof need === "object" &&
      need !== null &&
      Number.isInteger((need as { readonly number?: unknown }).number) &&
      typeof (need as { readonly why?: unknown }).why === "string",
  );

const judgementOf = (
  dir: string,
  readSet: ReadFile,
): { readonly judgement: Judgement } | { readonly problems: readonly string[] } => {
  const path = join(dir, "judgement.json");
  const stale = readSet.issues.filter((issue) => issue.stale).map((issue) => issue.number);
  if (!existsSync(path)) {
    return stale.length === 0
      ? { judgement: { issues: [] } }
      : { problems: stale.map((n) => `#${n} is stale and judgement.json is missing`) };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    return { problems: [`judgement.json does not parse: ${(error as Error).message}`] };
  }
  const entries = (raw as { readonly issues?: unknown } | null)?.issues;
  if (
    !Array.isArray(entries) ||
    !entries.every(
      (e: unknown) =>
        typeof e === "object" &&
        e !== null &&
        Number.isInteger((e as { readonly number?: unknown }).number) &&
        typeof (e as { readonly fingerprint?: unknown }).fingerprint === "string" &&
        Array.isArray((e as { readonly files?: unknown }).files) &&
        (e as { readonly files: readonly unknown[] }).files.every((f) => typeof f === "string") &&
        isNeedList((e as { readonly needs?: unknown }).needs) &&
        isNeedList((e as { readonly neededBy?: unknown }).neededBy),
    )
  ) {
    return {
      problems: [
        'judgement.json does not parse: it is not {"issues":[...]} in the shape --help gives',
      ],
    };
  }
  const judgement = raw as Judgement;
  const known = new Map(readSet.issues.map((issue) => [issue.number, issue.fingerprint]));
  const problems: string[] = [];
  const judged = judgement.issues.map((e) => e.number);
  for (const e of judgement.issues) {
    if (!known.has(e.number)) {
      problems.push(`#${e.number} is outside the set`);
    } else if (known.get(e.number) !== e.fingerprint) {
      problems.push(`#${e.number}: the fingerprint is not the one issues.json gives`);
    }
    for (const need of [...e.needs, ...e.neededBy]) {
      if (!known.has(need.number)) {
        problems.push(`#${e.number} names #${need.number}, which is outside the set`);
      }
      if (squeeze(need.why) === "") {
        problems.push(`#${e.number} names #${need.number} with an empty why`);
      }
    }
    for (const file of e.files) {
      if (!/^[^`\r\n]+$/u.test(file)) {
        problems.push(
          `#${e.number}: the file ${JSON.stringify(file)} cannot be written in a record`,
        );
      }
    }
  }
  for (const n of new Set(judged.filter((n, i) => judged.indexOf(n) !== i))) {
    problems.push(`#${n} is judged twice`);
  }
  for (const n of stale) {
    if (!judged.includes(n)) {
      problems.push(`#${n} is stale and the judgement does not judge it`);
    }
  }
  return problems.length > 0 ? { problems } : { judgement };
};

const writeRecord = (full: string, issue: Issue, body: string): void => {
  const payload = JSON.stringify({ body });
  if (issue.comment === null) {
    runOk(
      ["gh", "api", "-X", "POST", `repos/${full}/issues/${issue.number}/comments`, "--input", "-"],
      payload,
    );
  } else {
    runOk(
      [
        "gh",
        "api",
        "-X",
        "PATCH",
        `repos/${full}/issues/comments/${issue.comment.id}`,
        "--input",
        "-",
      ],
      payload,
    );
  }
};

const apply = (args: readonly string[]): string => {
  const out = outDir(args);
  const top = topLevel();
  let readSet: ReadFile;
  try {
    readSet = JSON.parse(readFileSync(join(out, "issues.json"), "utf8")) as ReadFile;
  } catch {
    throw new Failure(`no issues.json in ${out}. run deps.sh read --out ${out} first`);
  }
  const settings = parseSettings(settingsAt(top, readSet.sha));
  if ("problems" in settings) {
    return printed({ status: "stop", reason: "settings", problems: settings.problems });
  }
  const judged = judgementOf(out, readSet);
  if ("problems" in judged) {
    return printed({ status: "stop", reason: "judgement", problems: judged.problems });
  }
  const full = repo();
  const github = readGithub(full, settings.excludeLabels);
  const now = new Map(github.issues.map((issue) => [issue.number, issue]));
  const fresh = judged.judgement.issues.filter((e) => {
    const issue = now.get(e.number);
    return issue !== undefined && issue.inSet && issue.fingerprint === e.fingerprint;
  });
  const records = new Map(
    github.issues.flatMap((issue) =>
      issue.record === null ? [] : [[issue.number, issue.record] as const],
    ),
  );
  const merged = mergeJudgement(records, { issues: fresh });
  const graphIssues: readonly GraphIssue[] = github.issues.map((issue) => ({
    number: issue.number,
    inSet: issue.inSet,
    hold: issue.hold,
    started: issue.started,
    underway: issue.underway,
    record: merged.get(issue.number) ?? null,
  }));
  const edges: readonly Edge[] = github.issues.flatMap((issue) =>
    issue.blockedBy.filter((by) => now.has(by)).map((by) => ({ blocked: issue.number, by })),
  );
  const plan = derive(graphIssues, edges);
  if (plan.status === "cycle") {
    return printed({ status: "stop", reason: "cycle", cycle: plan.cycle });
  }
  const texts = new Map(
    plan.records.flatMap((lists) => {
      const record = merged.get(lists.number);
      return record === undefined
        ? []
        : [[lists.number, renderRecord({ ...record, ...lists })] as const];
    }),
  );
  const changed = (issue: Issue): boolean => {
    const text = texts.get(issue.number);
    return (
      text !== undefined &&
      text.trimEnd() !== (issue.comment?.body ?? "").replaceAll("\r", "").trimEnd()
    );
  };
  const written: number[] = [];
  for (const issue of github.issues.toSorted((a, b) => a.number - b.number)) {
    for (const edge of plan.added.filter((e) => e.blocked === issue.number)) {
      runOk(["gh", "issue", "edit", String(issue.number), "--add-blocked-by", String(edge.by)]);
    }
    for (const edge of plan.removed.filter((e) => e.blocked === issue.number)) {
      runOk(["gh", "issue", "edit", String(issue.number), "--remove-blocked-by", String(edge.by)]);
    }
    const text = texts.get(issue.number);
    if (text !== undefined && changed(issue)) {
      writeRecord(full, issue, text);
      written.push(issue.number);
    }
  }
  return printed({
    status: "ok",
    added: plan.added,
    removed: plan.removed,
    keptOff: plan.keptOff,
    held: plan.held,
    unordered: plan.unordered,
    waitsOnYou: plan.waitsOnYou,
    stale: github.issues
      .filter((issue) => issue.inSet && merged.get(issue.number)?.fingerprint !== issue.fingerprint)
      .map((issue) => issue.number),
    records: written,
  });
};

const main = (argv: readonly string[]): string => {
  const [command, ...rest] = argv;
  switch (command) {
    case undefined:
      throw new UsageError("");
    case "read":
      return read(rest);
    case "apply":
      return apply(rest);
    default:
      throw new UsageError(`unknown subcommand: ${command}`);
  }
};

entry(import.meta.url, "deps", USAGE, main);
