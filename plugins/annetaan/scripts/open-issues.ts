import { run } from "./command.ts";
import { fetchBranch } from "./fetch.ts";
import { readCutMark } from "./pure/cut.ts";
import { DEPS_RECORD, DESIGN_COMMENT } from "./pure/comment-markers.ts";
import { type DepsRecord, type FileTouch, fingerprintOf, parseRecord } from "./pure/deps-record.ts";
import { designFilesOf } from "./pure/design-review.ts";
import { SETTINGS_PATH } from "./pure/settings-file.ts";
import { Failure } from "./status.ts";

const HOLD_LABELS: readonly string[] = ["ask", "decision"];

export const DRIVE_DASHBOARD_LABEL = "drive-dashboard";

export const DEPS_DASHBOARD_LABEL = "deps-dashboard";

export const QUEUE_DASHBOARD_LABEL = "queue-dashboard";

export const DASHBOARD_LABELS: readonly string[] = [
  DRIVE_DASHBOARD_LABEL,
  DEPS_DASHBOARD_LABEL,
  QUEUE_DASHBOARD_LABEL,
];

const ISSUES_QUERY = `query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){
  label(name:"ask"){name}
  issues(states:OPEN,first:50,after:$after,orderBy:{field:CREATED_AT,direction:ASC}){
    pageInfo{hasNextPage endCursor}
    nodes{number title url body
      labels(first:50){nodes{name}}
      assignees(first:20){nodes{login}}
      blockedBy(first:50){nodes{number state}}
      comments(last:100){nodes{databaseId body}}}}}}`;

type Names = { readonly nodes: readonly { readonly name: string }[] };

type IssueNode = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly body: string | null;
  readonly labels: Names;
  readonly assignees: { readonly nodes: readonly { readonly login: string }[] };
  readonly blockedBy: {
    readonly nodes: readonly { readonly number: number; readonly state: string }[];
  };
  readonly comments: {
    readonly nodes: readonly { readonly databaseId: number; readonly body: string | null }[];
  };
};

type Page = {
  readonly label: { readonly name: string } | null;
  readonly issues: {
    readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
    readonly nodes: readonly IssueNode[];
  };
};

export type Issue = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
  readonly dashboard: boolean;
  readonly inSet: boolean;
  readonly hold: boolean;
  readonly fingerprint: string;
  readonly blockedBy: readonly number[];
  readonly comment: { readonly id: number; readonly body: string } | null;
  readonly record: DepsRecord | null;
  readonly designed: readonly FileTouch[] | null;
  readonly cut: boolean;
};

export type GithubState = {
  readonly askExists: boolean;
  readonly issues: readonly Issue[];
};

export const runOk = (argv: readonly string[], input?: string): string => {
  const result = run(argv, input === undefined ? {} : { input });
  if (result.code !== 0) {
    throw new Failure(`${argv.slice(0, 3).join(" ")}: ${result.stderr.trim()}`);
  }
  return result.stdout;
};

export const repo = (): string =>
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

export const readGithub = (full: string, excludeLabels: readonly string[]): GithubState => {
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
  const issues = nodes.map((node): Issue => {
    const labels = node.labels.nodes.map((label) => label.name);
    const assignees = node.assignees.nodes.map((assignee) => assignee.login);
    const dashboard = labels.some((label) => DASHBOARD_LABELS.includes(label));
    const hold =
      !dashboard &&
      labels.some((label) => HOLD_LABELS.includes(label) || excludeLabels.includes(label));
    const comment =
      node.comments.nodes
        .filter((c) => (c.body ?? "").startsWith(DEPS_RECORD))
        .map((c) => ({ id: c.databaseId, body: c.body ?? "" }))
        .at(-1) ?? null;
    const design = node.comments.nodes.find((c) => (c.body ?? "").startsWith(DESIGN_COMMENT));
    const fingerprint = fingerprintOf({ title: node.title, body: node.body });
    return {
      number: node.number,
      title: node.title,
      url: node.url,
      body: node.body ?? "",
      labels,
      assignees,
      dashboard,
      inSet: !hold && !dashboard,
      hold,
      fingerprint,
      blockedBy: node.blockedBy.nodes.filter((b) => b.state === "OPEN").map((b) => b.number),
      comment,
      record: comment === null ? null : parseRecord(comment.body),
      designed: designFilesOf(design?.body ?? "", fingerprint),
      cut: node.comments.nodes.some((c) => readCutMark(c.body ?? "") !== null),
    };
  });
  return { askExists: first?.label !== null && first?.label !== undefined, issues };
};

const DEFAULT_HEAD = /^ref: refs\/heads\/(\S+)\tHEAD$/mu;

export type OriginDefault = { readonly branch: string; readonly ref: string; readonly sha: string };

export const originDefault = (top: string): OriginDefault => {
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
  return { branch, ref, sha: runOk(["git", "-C", top, "rev-parse", ref]).trim() };
};

export const settingsAt = (top: string, ref: string): string | null => {
  const shown = run(["git", "-C", top, "show", `${ref}:${SETTINGS_PATH}`]);
  return shown.code === 0 ? shown.stdout : null;
};
