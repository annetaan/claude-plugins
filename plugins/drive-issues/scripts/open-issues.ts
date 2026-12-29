import { run, runOk } from "./command.ts";
import { fetchBranch } from "./fetch.ts";
import { DEPS_RECORD } from "./pure/drive-comments.ts";
import {
  type DepsRecord,
  type FileTouch,
  fileListFromComment,
  parseRecord,
} from "./pure/deps-record.ts";
import { fingerprintOf } from "./pure/file-list.ts";
import { canWrite, isMarked, MARK_LABEL, placeOf } from "./pure/issue-set.ts";
import { Failure } from "./status.ts";

const ISSUES_QUERY = `query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){
  ask: label(name:"ask"){name}
  auto: label(name:"${MARK_LABEL}"){name}
  issues(states:OPEN,first:50,after:$after,orderBy:{field:CREATED_AT,direction:ASC}){
    pageInfo{hasNextPage endCursor}
    nodes{number title url body author{__typename login}
      parent{url repository{nameWithOwner} labels(first:50){nodes{name}}}
      labels(first:50){nodes{name}}
      assignees(first:20){nodes{login}}
      blockedBy(first:50){nodes{number state}}
      comments(last:100){nodes{databaseId body}}}}}}`;

type Names = { readonly nodes: readonly { readonly name: string }[] };

type Author = { readonly __typename: string; readonly login: string };

type IssueNode = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly body: string | null;
  readonly author: Author | null;
  readonly parent: {
    readonly url: string;
    readonly repository: { readonly nameWithOwner: string };
    readonly labels: Names;
  } | null;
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
  readonly ask: { readonly name: string } | null;
  readonly auto: { readonly name: string } | null;
  readonly issues: {
    readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
    readonly nodes: readonly IssueNode[];
  };
};

const namesOf = ({ nodes }: Names): readonly string[] => nodes.map(({ name }) => name);

export type Issue = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
  readonly author: string | null;
  readonly marked: boolean;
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
  readonly labelsThere: { readonly ask: boolean; readonly auto: boolean };
  readonly issues: readonly Issue[];
};

export const repo = (): string =>
  (
    JSON.parse(runOk(["gh", "repo", "view", "--json", "nameWithOwner"])) as {
      readonly nameWithOwner: string;
    }
  ).nameWithOwner;

const graphql = (
  full: string,
  query: string,
  variables: readonly (readonly [string, string])[],
): readonly string[] => {
  const slash = full.indexOf("/");
  const fields = [
    ["query", query],
    ["owner", full.slice(0, slash)],
    ["name", full.slice(slash + 1)],
    ...variables,
  ];
  return ["gh", "api", "graphql", ...fields.flatMap(([key, value]) => ["-f", `${key}=${value}`])];
};

const page = (full: string, after: string | null): Page => {
  const argv = graphql(full, ISSUES_QUERY, after === null ? [] : [["after", after]]);
  const parsed = JSON.parse(runOk(argv)) as {
    readonly data?: { readonly repository?: Page | null } | null;
  };
  const found = parsed.data?.repository ?? null;
  if (found === null) {
    throw new Failure(`cannot read the issues of ${full}`);
  }
  return found;
};

type Collaborators = {
  readonly edges: readonly {
    readonly permission: string;
    readonly node: { readonly login: string };
  }[];
};

const writersAmong = (full: string, logins: readonly string[]): ReadonlySet<string> => {
  if (logins.length === 0) {
    return new Set();
  }
  const query = `query($owner:String!,$name:String!${logins.map((_, i) => `,$l${i}:String!`).join("")}){repository(owner:$owner,name:$name){
  ${logins.map((_, i) => `a${i}: collaborators(login:$l${i}, first:1){edges{permission node{login}}}`).join("\n  ")}}}`;
  const unread = (detail: string): Failure =>
    new Failure(
      `cannot read who has write access to ${full}, which needs write access to it: ${detail}`,
    );
  const said = run(
    graphql(
      full,
      query,
      logins.map((login, i) => [`l${i}`, login] as const),
    ),
  );
  if (said.code !== 0) {
    throw unread(said.stderr.trim());
  }
  const { data } = JSON.parse(said.stdout) as {
    readonly data?: {
      readonly repository?: Readonly<Record<string, Collaborators | null>> | null;
    } | null;
  };
  return new Set(
    logins.filter((login, i) => {
      const found = data?.repository?.[`a${i}`] ?? null;
      if (found === null) {
        throw unread(`GitHub gave no answer for ${login}`);
      }
      return found.edges.some(
        ({ permission, node }) =>
          node.login.toLowerCase() === login.toLowerCase() && canWrite(permission),
      );
    }),
  );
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
  const cutUrls = new Set(
    nodes
      .filter((node) => namesOf(node.labels).includes("planned"))
      .map((node) => node.parent?.url),
  );
  const marks = new Map(
    nodes.map((node) => [
      node.number,
      isMarked(
        {
          labels: namesOf(node.labels),
          parent:
            node.parent === null
              ? null
              : {
                  repository: node.parent.repository.nameWithOwner,
                  labels: namesOf(node.parent.labels),
                },
        },
        full,
      ),
    ]),
  );
  const writers = writersAmong(full, [
    ...new Set(
      nodes.flatMap(({ number, author }) =>
        marks.get(number) === true && author?.__typename === "User" ? [author.login] : [],
      ),
    ),
  ]);
  const issues = nodes.map((node): Issue => {
    const labels = namesOf(node.labels);
    const marked = marks.get(node.number) === true;
    const assignees = node.assignees.nodes.map((assignee) => assignee.login);
    const authorWrites = node.author?.__typename === "User" && writers.has(node.author.login);
    const comment =
      node.comments.nodes
        .filter((c) => (c.body ?? "").startsWith(DEPS_RECORD))
        .map((c) => ({ id: c.databaseId, body: c.body ?? "" }))
        .at(-1) ?? null;
    const fingerprint = fingerprintOf({ title: node.title, body: node.body });
    return {
      number: node.number,
      title: node.title,
      url: node.url,
      body: node.body ?? "",
      labels,
      assignees,
      author: node.author?.login ?? null,
      marked,
      ...placeOf({ labels, marked, authorWrites }, excludeLabels),
      fingerprint,
      blockedBy: node.blockedBy.nodes.filter((b) => b.state === "OPEN").map((b) => b.number),
      comment,
      record: comment === null ? null : parseRecord(comment.body),
      designed:
        node.comments.nodes
          .map((c) => fileListFromComment(c.body ?? "", fingerprint))
          .findLast((files) => files !== null) ?? null,
      cut: cutUrls.has(node.url),
    };
  });
  return {
    labelsThere: { ask: (first?.ask ?? null) !== null, auto: (first?.auto ?? null) !== null },
    issues,
  };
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
