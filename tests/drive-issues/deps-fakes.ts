import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FileTouch } from "../../plugins/drive-issues/scripts/pure/deps-record.ts";
import type { Fake, FakeAnswer, FakeCall, Fakes } from "../helpers/fake-commands.ts";

export const statePath = (dir: string): string => join(dir, "state.json");
export const writesPath = (dir: string): string => join(dir, "writes.log");
export const turnsPath = (dir: string): string => join(dir, "turns.json");
export const callsPath = (dir: string): string => join(dir, "calls.log");

export const DASHBOARD = "dashboard: ";

export type FakeComment = { id: number; body: string; login?: string; updated_at?: string };

export type FakeIssue = {
  number: number;
  title: string;
  body: string;
  labels: string[];
  assignees: string[];
  state: string;
  blockedBy: number[];
  comments: FakeComment[];
  readonly parent?: number;
  readonly unmarked?: boolean;
  readonly author?: string;
};

export type FakeState = {
  ask: boolean;
  skillLabels: string[];
  nextId: number;
  nextIssue: number;
  login: string;
  failOn: string | null;
  failAfterPost: boolean;
  posted: boolean;
  lagging: boolean;
  unlisted: number[];
  rivals: FakeComment[];
  lockTexts: string[];
  issues: FakeIssue[];
};

export type Judged = {
  files?: readonly (string | FileTouch)[];
  needs?: readonly number[];
  neededBy?: readonly number[];
  label?: string;
};

export type Entry = {
  number: number;
  files: readonly FileTouch[];
  needs: readonly { number: number; why: string }[];
  neededBy: readonly { number: number; why: string }[];
  label: string | null;
};

export type Turn = {
  verdicts?: Readonly<Record<number, Judged>>;
  entries?: readonly Entry[];
  leaveOut?: readonly number[];
  exit?: number;
  stderr?: string;
  stdout?: string;
  sleepMs?: number;
  late?: boolean;
  ageMs?: number;
  rival?: FakeComment;
  edits?: Readonly<Record<number, Partial<FakeIssue>>>;
};

export type Call = {
  args: readonly string[];
  cwd: string;
  memoryOff: string | null;
  prompt: string;
  issues: readonly (Record<string, unknown> & { number: number; judge: boolean })[];
};

const dirOf = (call: FakeCall): string => call.env["FAKE_DIR"] ?? "";

const stateOf = (call: FakeCall): FakeState =>
  JSON.parse(readFileSync(statePath(dirOf(call)), "utf8")) as FakeState;

const urlOf = (n: number): string => `https://github.com/o/r/issues/${n}`;

const namesOf = (labels: readonly string[]): unknown => ({
  nodes: labels.map((name) => ({ name })),
});

const labelsIn = ({ labels, unmarked }: FakeIssue): readonly string[] =>
  unmarked === true || labels.some((label) => label.endsWith("-dashboard"))
    ? labels
    : [...labels, "auto"];

const now = (): string => new Date().toISOString();

const reaches = (
  from: number,
  to: number,
  blockersOf: (n: number) => readonly number[],
  seen: ReadonlySet<number> = new Set(),
): boolean =>
  from === to ||
  (!seen.has(from) &&
    blockersOf(from).some((n) => reaches(n, to, blockersOf, new Set([...seen, from]))));

const COMMENT_PATH =
  /^repos\/o\/r\/issues\/(?:(?<issue>[0-9]+)\/comments|comments\/(?<comment>[0-9]+))$/u;
const ISSUE_PATH = /^repos\/o\/r\/issues\/(?<issue>[0-9]+)$/u;
const MAX_BODY = 65_536;

const groupsOf = (
  args: readonly string[],
  pattern: RegExp,
): Readonly<Record<string, string | undefined>> | undefined =>
  args.map((arg) => pattern.exec(arg)?.groups).find((groups) => groups !== undefined);

class NotFound extends Error {}

const ghAnswer = (call: FakeCall): FakeAnswer => {
  const { args } = call;
  const state = stateOf(call);
  const said = args.join(" ");
  const [command, verb, third = ""] = args;
  const printed: string[] = [];
  const say = (text: string): void => {
    printed.push(text);
  };
  const log = (line: string): void => {
    appendFileSync(writesPath(dirOf(call)), `${line}\n`);
  };
  const done = (): FakeAnswer => {
    writeFileSync(statePath(dirOf(call)), JSON.stringify(state));
    return { code: 0, stdout: printed.join(""), stderr: "" };
  };
  const refused = (message: string): FakeAnswer => ({
    code: 1,
    stdout: "",
    stderr: `${message}\n`,
  });
  const byNo = (n: number): FakeIssue => {
    const found = state.issues.find((issue) => issue.number === n);
    if (found === undefined) {
      throw new NotFound(`no issue ${n}`);
    }
    return found;
  };
  const field = (name: string): string =>
    (args.find((arg) => arg.startsWith(`${name}=`)) ?? "").slice(name.length + 1);
  const flag = (name: string): string => args[args.indexOf(name) + 1] ?? "";
  const nextId = (): number => {
    state.nextId += 1;
    return state.nextId;
  };
  if (
    state.failOn !== null &&
    said.startsWith(state.failOn) &&
    (!state.failAfterPost || state.posted)
  ) {
    return refused("HTTP 502");
  }
  if (said === "repo view --json nameWithOwner") {
    say(JSON.stringify({ nameWithOwner: "o/r" }));
    return done();
  }
  if (said === "api user --jq .login") {
    say(`${state.login}\n`);
    return done();
  }
  if (command === "api" && field("query").includes(": collaborators(")) {
    const asked = [...field("query").matchAll(/(a[0-9]+): collaborators\(login:\$(l[0-9]+)/gu)].map(
      ([, alias = "", variable = ""]) => [alias, field(variable)] as const,
    );
    say(
      JSON.stringify({
        data: {
          repository: Object.fromEntries(
            asked.map(([alias, login]) => [
              alias,
              { edges: login === state.login ? [{ permission: "WRITE", node: { login } }] : [] },
            ]),
          ),
        },
      }),
    );
    return done();
  }
  if (command === "api" && verb === "graphql") {
    say(
      JSON.stringify({
        data: {
          repository: {
            ask: state.ask ? { name: "ask" } : null,
            auto: { name: "auto" },
            issues: {
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: state.issues
                .filter((i) => i.state === "OPEN")
                .map((i) => ({
                  number: i.number,
                  title: i.title,
                  url: urlOf(i.number),
                  body: i.body,
                  author: { __typename: "User", login: i.author ?? state.login },
                  parent:
                    i.parent === undefined
                      ? null
                      : {
                          url: urlOf(i.parent),
                          repository: { nameWithOwner: "o/r" },
                          labels: namesOf(labelsIn(byNo(i.parent))),
                        },
                  labels: namesOf(labelsIn(i)),
                  assignees: { nodes: i.assignees.map((login) => ({ login })) },
                  blockedBy: {
                    nodes: i.blockedBy.map((n) => ({ number: n, state: byNo(n).state })),
                  },
                  comments: { nodes: i.comments.map((c) => ({ databaseId: c.id, body: c.body })) },
                })),
            },
          },
        },
      }),
    );
    return done();
  }
  const listed = args.find((arg) => arg.startsWith("repos/o/r/issues?labels="));
  if (command === "api" && listed !== undefined) {
    const query = new URLSearchParams(listed.split("?")[1]);
    for (const issue of state.issues) {
      if (
        issue.labels.includes(query.get("labels") ?? "") &&
        issue.state === query.get("state")?.toUpperCase() &&
        !state.unlisted.includes(issue.number)
      ) {
        say(`${issue.number}\n`);
      }
    }
    return done();
  }
  const commentPath = groupsOf(args, COMMENT_PATH);
  const method = args.includes("-X") ? flag("-X") : args.includes("-f") ? "POST" : "GET";
  if (command === "api" && commentPath !== undefined && args.includes("--input")) {
    const { body } = JSON.parse(call.input) as { readonly body: string };
    if (method === "POST") {
      const n = Number(commentPath["issue"]);
      byNo(n).comments.push({ id: nextId(), body });
      log(`comment ${n}`);
    } else {
      const id = Number(commentPath["comment"]);
      for (const issue of state.issues) {
        for (const comment of issue.comments.filter((c) => c.id === id)) {
          comment.body = body;
          log(`comment edit ${issue.number}`);
        }
      }
    }
    say("{}");
    return done();
  }
  if (command === "api" && commentPath !== undefined) {
    if (method === "GET") {
      for (const comment of byNo(Number(commentPath["issue"])).comments) {
        const at = comment.updated_at ?? now();
        say(
          `${JSON.stringify({
            id: comment.id,
            login: comment.login ?? state.login,
            body: comment.body,
            created_at: at,
            updated_at: at,
          })}\n`,
        );
      }
      return done();
    }
    if (method === "POST") {
      const n = Number(commentPath["issue"]);
      const id = nextId();
      state.posted = true;
      byNo(n).comments.push(
        { id, login: state.login, body: field("body"), updated_at: now() },
        ...state.rivals,
      );
      state.rivals = [];
      state.lockTexts.push(field("body"));
      log(`${DASHBOARD}post ${n} ${field("body").split(" (")[0]}`);
      say(`${id}\n`);
      return done();
    }
    const id = Number(commentPath["comment"]);
    const issue = state.issues.find((i) => i.comments.some((c) => c.id === id));
    const comment = issue?.comments.find((c) => c.id === id);
    if (issue === undefined || comment === undefined) {
      return refused("gh: Not Found (HTTP 404)");
    }
    if (method === "DELETE") {
      issue.comments = issue.comments.filter((other) => other !== comment);
      log(`${DASHBOARD}delete ${id}`);
    } else {
      comment.body = field("body");
      state.lockTexts.push(field("body"));
      comment.updated_at = now();
      log(`${DASHBOARD}edit ${id}`);
    }
    return done();
  }
  const issuePath = groupsOf(args, ISSUE_PATH);
  if (command === "api" && issuePath !== undefined) {
    const n = Number(issuePath["issue"]);
    if (field("body").length > MAX_BODY) {
      return refused("gh: Validation Failed: body is too long (HTTP 422)");
    }
    byNo(n).body = field("body");
    log(`${DASHBOARD}body ${n}`);
    say(`${urlOf(n)}\n`);
    return done();
  }
  if (command === "issue" && verb === "create") {
    state.nextIssue += 1;
    const n = state.nextIssue;
    if (state.lagging) {
      state.unlisted.push(n);
    }
    state.issues.push({
      number: n,
      title: flag("--title"),
      body: flag("--body"),
      labels: [flag("--label")],
      assignees: [],
      state: "OPEN",
      blockedBy: [],
      comments: [],
    });
    log(`${DASHBOARD}create ${n}`);
    say(`${urlOf(n)}\n`);
    return done();
  }
  if (command === "issue" && verb === "reopen") {
    byNo(Number(third)).state = "OPEN";
    log(`${DASHBOARD}reopen ${third}`);
    return done();
  }
  if (command === "issue" && verb === "close") {
    const issue = byNo(Number(third));
    issue.state = "CLOSED";
    issue.comments.push({
      id: nextId(),
      login: state.login,
      body: flag("--comment"),
      updated_at: now(),
    });
    log(`${DASHBOARD}close ${third} ${flag("--comment")}`);
    return done();
  }
  if (command === "issue" && verb === "view") {
    const { number, body } = byNo(Number(third));
    say(JSON.stringify({ number, url: urlOf(number), body }));
    return done();
  }
  if (command === "issue" && verb === "edit") {
    const issue = byNo(Number(third));
    const [, , , change = "", value = ""] = args;
    if (change === "--add-label") {
      if (!state.skillLabels.includes(value)) {
        return refused(`failed to update ${urlOf(issue.number)}: '${value}' not found`);
      }
      issue.labels = [...issue.labels, value];
      log(`issue edit ${args.slice(2).join(" ")}`);
      return done();
    }
    if (change !== "--add-blocked-by" && change !== "--remove-blocked-by") {
      return refused(`fake gh: unexpected ${said}`);
    }
    const by = Number(value);
    if (change === "--add-blocked-by" && reaches(by, issue.number, (n) => byNo(n).blockedBy)) {
      return refused("this dependency would create a cycle (addBlockedBy)");
    }
    issue.blockedBy =
      change === "--add-blocked-by"
        ? [...issue.blockedBy, by]
        : issue.blockedBy.filter((n) => n !== by);
    log(`issue edit ${args.slice(2).join(" ")}`);
    return done();
  }
  if (command === "label" && verb === "create") {
    if (third === "ask") {
      state.ask = true;
      log("label create ask");
    } else if (!third.endsWith("-dashboard")) {
      if (state.skillLabels.includes(third)) {
        return refused(`label with name "${third}" already exists`);
      }
      if (flag("--description").length > 100) {
        return refused("HTTP 422: Validation Failed: description is too long");
      }
      state.skillLabels.push(third);
      log(`label create ${third} ${flag("--color")} ${flag("--description")}`);
    } else {
      log(`${DASHBOARD}label ${third}`);
    }
    return done();
  }
  return refused(`fake gh: unexpected ${said}`);
};

const gh: Fake = (call) => {
  try {
    return ghAnswer(call);
  } catch (error) {
    if (error instanceof NotFound) {
      return { code: 1, stdout: "", stderr: `gh: ${error.message} (HTTP 404)\n` };
    }
    throw error;
  }
};

const entryOf = (n: number, verdict: Judged = {}): Entry => ({
  number: n,
  files: (verdict.files ?? []).map((file) =>
    typeof file === "string" ? { path: file, kind: "wide" } : file,
  ),
  needs: (verdict.needs ?? []).map((number) => ({ number, why: `#${n} uses #${number}` })),
  neededBy: (verdict.neededBy ?? []).map((number) => ({ number, why: `#${number} uses #${n}` })),
  label: verdict.label ?? null,
});

const isDepsDashboard = (issue: FakeIssue): boolean => issue.labels.includes("deps-dashboard");

const afterTurn = (issue: FakeIssue, turn: Turn): FakeIssue => {
  const edited = { ...issue, ...turn.edits?.[issue.number] };
  if (!isDepsDashboard(edited)) {
    return edited;
  }
  const { ageMs, rival } = turn;
  const aged =
    ageMs === undefined
      ? edited.comments
      : edited.comments.map((comment) => ({
          ...comment,
          updated_at: new Date(Date.now() - ageMs).toISOString(),
        }));
  return { ...edited, comments: [...(rival === undefined ? [] : [rival]), ...aged] };
};

const claude: Fake = (call) => {
  const dir = dirOf(call);
  const prompt = call.input;
  const issues = JSON.parse(
    /\n<issues>\n(?<issues>[^]*?)\n<\/issues>\n/u.exec(prompt)?.groups?.["issues"] ?? "[]",
  ) as Call["issues"];
  const recorded: Call = {
    args: call.args,
    cwd: call.cwd,
    memoryOff: call.env["CLAUDE_CODE_DISABLE_AUTO_MEMORY"] ?? null,
    prompt,
    issues,
  };
  appendFileSync(callsPath(dir), `${JSON.stringify(recorded)}\n`);
  appendFileSync(writesPath(dir), `${DASHBOARD}judge\n`);
  const [turn = {}, ...later] = JSON.parse(readFileSync(turnsPath(dir), "utf8")) as readonly Turn[];
  writeFileSync(turnsPath(dir), JSON.stringify(later));
  const state = stateOf(call);
  writeFileSync(
    statePath(dir),
    JSON.stringify({ ...state, issues: state.issues.map((issue) => afterTurn(issue, turn)) }),
  );
  const entries =
    turn.entries ??
    issues
      .filter((i) => i.judge && !(turn.leaveOut ?? []).includes(i.number))
      .map((i) => entryOf(i.number, turn.verdicts?.[i.number]));
  const early = turn.late
    ? JSON.stringify({ result: "late", structured_output: { issues: entries } })
    : "";
  if (turn.sleepMs !== undefined) {
    return { code: 0, stdout: early, stderr: "", holdMs: turn.sleepMs };
  }
  const answer =
    turn.exit === undefined
      ? (turn.stdout ?? JSON.stringify({ structured_output: { issues: entries } }))
      : "";
  return { code: turn.exit ?? 0, stdout: `${early}${answer}`, stderr: turn.stderr ?? "" };
};

export const fakes: Fakes = { gh, claude };
