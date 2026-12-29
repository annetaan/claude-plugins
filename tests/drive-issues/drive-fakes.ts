import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MacSleep } from "../../plugins/drive-issues/scripts/pmset.ts";
import type { LabelEvent } from "../../plugins/drive-issues/skills/drive/scripts/pure/label-repair.ts";
import type { Fake, FakeAnswer, FakeCall, Fakes } from "../helpers/fake-commands.ts";

export const statePath = (dir: string): string => join(dir, "state.json");
export const callsPath = (dir: string): string => join(dir, "calls.log");
export const idsPath = (dir: string): string => join(dir, "ids.log");

export type Terminal = {
  address: string;
  agent: string | null;
  state: "live" | "finished";
  status: { app?: string; state: string; kind?: string; msg?: string } | null;
  status_ms?: number;
  created_ms?: number;
  pid?: number;
  foreground?: { name: string; pid: number } | null;
  labels: Record<string, string>;
  argv?: string[];
  screen?: string;
};

export type FakeIssue = {
  number: number;
  title: string;
  body: string;
  labels: string[];
  assignees: string[];
  state: "OPEN" | "CLOSED";
  closedAt: string | null;
  blockedBy: number[];
  comments: string[];
  prs: { url: string; isDraft: boolean; state: string }[];
  readonly parent?: number;
  readonly unmarked?: boolean;
  readonly author?: string | null;
  readonly byBot?: boolean;
  readonly createdAt?: string;
};

export type Note = {
  readonly id: number;
  readonly issue: number;
  readonly login: string;
  body: string;
  readonly created_at: string;
  updated_at: string;
};

export type Usage = {
  readonly used: number | null;
  readonly resetsIn: number;
  readonly weekUsed: number;
  readonly weekResetsIn: number;
};

export type AssignedEvent = {
  readonly id: number;
  readonly created_at: string;
  readonly login: string;
};

export type Reply = {
  readonly login: string;
  readonly body?: string;
  readonly wakes: boolean;
  readonly issue?: Partial<FakeIssue> & { readonly number: number };
};

export type OpenPr = {
  readonly number: number;
  readonly url: string;
  readonly headRefName: string;
  readonly headRefOid: string;
  readonly isCrossRepository: boolean;
  readonly author: { readonly login: string };
  readonly createdAt: string;
  readonly closingIssuesReferences: readonly { readonly url: string }[];
  state: "OPEN" | "CLOSED" | "MERGED";
};

export type HcWait = "news" | "message" | "empty" | "timeout" | "not_found";

export type ChangeAfter = {
  readonly issue: Partial<FakeIssue>;
  readonly timeline?: readonly AssignedEvent[];
};

export type Relabel = {
  readonly after: string;
  readonly labels: Readonly<Record<string, string>>;
};

export type FakePlugin = {
  readonly versions: readonly string[];
  readonly copies: string;
  readonly update: { readonly code: number; readonly stdout: string; readonly gives: string };
};

export type AppError = { readonly json: string } | { readonly stderr: string };

export type FakeState = {
  plugin: FakePlugin | null;
  readonly skillPlugins: Readonly<Record<string, string>> | "unreadable";
  readonly spaces: unknown;
  terminals: Terminal[];
  next: number;
  issues: FakeIssue[];
  readonly merged: unknown;
  readonly auth: boolean;
  waits: Readonly<Record<string, HcWait | readonly HcWait[]>>;
  readonly usage: Usage | null;
  readonly mac: MacSleep | null;
  readonly login: string;
  notes: Note[];
  nextNote: number;
  nextIssue: number;
  timeline: Readonly<Record<number, readonly AssignedEvent[]>>;
  readonly labelEvents: Readonly<Record<number, readonly LabelEvent[]>>;
  openPrs: OpenPr[];
  readonly unlisted: readonly number[];
  readonly rivalDashboard: FakeIssue | null;
  readonly rivals: Readonly<Record<number, string>>;
  readonly replies: Readonly<Record<string, Reply>>;
  readonly changesAfter: Readonly<Record<string, ChangeAfter>>;
  failsOnce: string | readonly string[] | null;
  readonly failsAlways: string | readonly string[] | null;
  releaseApplied: "assignee" | "driving" | "both" | null;
  readonly hcText: string | null;
  rmFailsOnce: boolean;
  lsErrors: AppError | null | readonly (AppError | null)[];
  relabels: readonly Relabel[];
  readonly pageSize: number;
  autoLabel: boolean;
  readonly permissions: Readonly<Record<string, string>>;
};

type Opened = {
  readonly state: FakeState;
  readonly say: (text: string) => void;
  readonly out: (value: unknown) => void;
  readonly done: (code?: number, stderr?: string) => FakeAnswer;
};

const dirOf = (call: FakeCall): string => call.env["FAKE_DIR"] ?? "";

const relabelled = (
  labels: Readonly<Record<string, string>>,
  changes: readonly (readonly [string, string])[],
): Record<string, string> =>
  Object.fromEntries(
    Object.entries({ ...labels, ...Object.fromEntries(changes) }).filter(
      ([, value]) => value !== "",
    ),
  );

const matches = (said: string, pattern: string): boolean => {
  const [start = "", ...held] = pattern.split("*");
  return held.length === 0
    ? said === pattern
    : said.startsWith(start) && held.every((text) => said.includes(text));
};

const opened = (name: string, call: FakeCall): Opened => {
  const file = statePath(dirOf(call));
  const state = JSON.parse(readFileSync(file, "utf8")) as FakeState;
  appendFileSync(callsPath(dirOf(call)), `${JSON.stringify([name, ...call.args])}\n`);
  const printed: string[] = [];
  const say = (text: string): void => {
    printed.push(text);
  };
  return {
    state,
    say,
    out: (value) => {
      say(`${JSON.stringify(value)}\n`);
    },
    done: (code = 0, stderr = "") => {
      const said = [name, ...call.args].join(" ");
      const due = state.relabels.find(({ after }) => matches(said, after));
      if (due !== undefined) {
        state.relabels = state.relabels.filter((each) => each !== due);
        state.terminals = state.terminals.map((terminal) =>
          terminal.address === "t1"
            ? { ...terminal, labels: relabelled(terminal.labels, Object.entries(due.labels)) }
            : terminal,
        );
      }
      writeFileSync(file, JSON.stringify(state));
      return { code, stdout: printed.join(""), stderr };
    },
  };
};

const valuesOf = (args: readonly string[], flag: string): readonly string[] =>
  args.flatMap((arg, i) => (arg === flag ? [args[i + 1] ?? ""] : []));

const valueOf = (args: readonly string[], flag: string): string => valuesOf(args, flag)[0] ?? "";

const fieldOf = (args: readonly string[], name: string): string =>
  (args.find((arg) => arg.startsWith(`${name}=`)) ?? "").slice(name.length + 1);

const pairOf = (text: string): readonly [string, string] => {
  const [key = "", value = ""] = text.split(/=(.*)/su);
  return [key, value];
};

const herdrApp: Fake = (call) => {
  const { state, say, out, done } = opened("herdr-app", call);
  const [command, verb] = call.args;
  if (command === "ls") {
    const queued = state.lsErrors;
    const [error = null, ...later] = Array.isArray(queued) ? queued : [queued as AppError | null];
    if (Array.isArray(queued)) {
      state.lsErrors = later;
    }
    if (error !== null) {
      if ("stderr" in error) {
        return done(2, `${error.stderr}\n`);
      }
      say(`${JSON.stringify({ error: error.json }, null, 2)}\n`);
      return done(1);
    }
    out({ spaces: state.spaces });
    return done();
  }
  if (command === "do" && verb === "tab.new") {
    state.terminals.push({
      address: "t9",
      agent: "drive-issues",
      state: "live",
      status: null,
      labels: {},
    });
    out({ pane: "p9", terminal: "t9" });
    return done();
  }
  out({ error: "unexpected call" });
  return done(1);
};

const hc: Fake = (call) => {
  const { state, say, out, done } = opened("hc", call);
  const args = call.args.filter((arg) => arg !== "--json");
  appendFileSync(
    idsPath(dirOf(call)),
    `${JSON.stringify([call.env["HC_TERMINAL_ID"] ?? null, ...args])}\n`,
  );
  const fail = (kind: string, message: string): FakeAnswer =>
    done(3, JSON.stringify({ error: { kind, message } }));
  if (state.hcText !== null) {
    say(state.hcText);
    return done();
  }
  const [command, target = ""] = args;
  if (command === "ls") {
    const all = args.includes("--all");
    const labels = valuesOf(args, "--label").map(pairOf);
    out({
      terminals: state.terminals
        .filter((t) => all || t.state === "live")
        .filter((t) => labels.every(([key, value]) => t.labels[key] === value))
        .map((t) => ({
          address: t.address,
          agent: t.agent,
          state: t.state,
          status: t.status?.state,
        })),
    });
    return done();
  }
  if (command === "run") {
    const address = `t${state.next}`;
    state.next += 1;
    state.terminals.push({
      address,
      agent: "claude-code",
      state: "live",
      status: null,
      status_ms: 1,
      created_ms: 1,
      labels: Object.fromEntries(valuesOf(args, "--label").map(pairOf)),
      argv: args.slice(args.indexOf("claude")),
    });
    out({ address });
    return done();
  }
  if (command === "wait") {
    const parent = args[3] ?? "";
    const [answer, ...later] = [state.waits[parent] ?? []].flat();
    state.waits = { ...state.waits, [parent]: later };
    if (answer === undefined) {
      return fail("no_answer", `the test gives no further answer to a wait of ${parent}`);
    }
    if (answer === "not_found") {
      return fail("not_found", `no terminal ${parent}`);
    }
    out({
      children:
        answer === "empty" || answer === "message"
          ? []
          : [{ terminal: "t3", reason: answer === "news" ? "status" : "running" }],
      reason: answer === "timeout" || answer === "message" ? answer : "children",
      terminal: parent,
    });
    return done();
  }
  if (command === "rm") {
    if (state.rmFailsOnce) {
      state.rmFailsOnce = false;
      return fail("busy", `terminal ${target} cannot be removed`);
    }
    state.terminals = state.terminals.filter((t) => t.address !== target);
    out({});
    return done();
  }
  if (!["get", "label", "kill", "read", "send"].includes(command ?? "")) {
    return fail("usage", "unexpected call");
  }
  const found = state.terminals.find((t) => t.address === target);
  if (found === undefined) {
    return fail("not_found", `no terminal ${target}`);
  }
  if (command === "get") {
    out(found);
  } else if (command === "read") {
    out({ text: found.screen ?? "" });
  } else if (command === "send") {
    if (found.status?.state === "blocked") {
      return fail("blocked", `terminal ${target} is blocked`);
    }
    out({});
  } else if (command === "kill") {
    found.state = "finished";
    found.status = null;
    out({});
  } else {
    found.labels = relabelled(found.labels, args.slice(2).map(pairOf));
    out({});
  }
  return done();
};

const urlOf = (n: number): string => `https://github.com/o/r/issues/${n}`;

const namesOf = (labels: readonly string[]): unknown => ({
  nodes: labels.map((name) => ({ name })),
});

const loginsOf = (logins: readonly string[]): unknown => ({
  nodes: logins.map((login) => ({ login })),
});

const ISSUE_PATH =
  /^repos\/o\/r\/issues\/(?:(?<issue>[0-9]+)(?<tail>\/comments|\/timeline)?|comments\/(?<comment>[0-9]+))$/u;

const listOf = (calls: string | readonly string[] | null): readonly string[] =>
  calls === null ? [] : [calls].flat();

const methodOf = (args: readonly string[]): string =>
  args.includes("-X") ? valueOf(args, "-X") : args.includes("-f") ? "POST" : "GET";

class NotFound extends Error {}

const issueIn = (state: FakeState, n: number): FakeIssue => {
  const found = state.issues.find((issue) => issue.number === n);
  if (found === undefined) {
    throw new NotFound(`no issue ${n}`);
  }
  return found;
};

const notesOn = (state: FakeState, n: number): readonly Note[] =>
  state.notes.filter((note) => note.issue === n);

const labelsIn = ({ labels, unmarked }: FakeIssue): readonly string[] =>
  unmarked === true || labels.some((label) => label.endsWith("-dashboard"))
    ? labels
    : [...labels, "auto"];

const authorOf = (state: FakeState, { author, byBot }: FakeIssue): unknown =>
  author === null
    ? null
    : { __typename: byBot === true ? "Bot" : "User", login: author ?? state.login };

const parentOf = (state: FakeState, n: number): unknown => ({
  url: urlOf(n),
  repository: { nameWithOwner: "o/r" },
  labels: namesOf(state.issues.filter((i) => i.number === n).flatMap(labelsIn)),
});

const collaborators = (state: FakeState, args: readonly string[]): unknown =>
  Object.fromEntries(
    [...fieldOf(args, "query").matchAll(/(a[0-9]+): collaborators\(login:\$(l[0-9]+)/gu)].map(
      ([, alias = "", variable = ""]) => {
        const login = fieldOf(args, variable);
        const permission = state.permissions[login] ?? (login === state.login ? "ADMIN" : null);
        return [
          alias,
          { edges: permission === null ? [] : [{ permission, node: { login } }] },
        ] as const;
      },
    ),
  );

const openIssues = (state: FakeState, after: string): unknown => {
  const open = state.issues.filter((i) => i.state === "OPEN");
  const start = Number(after);
  const end = start + state.pageSize;
  return {
    data: {
      repository: {
        ask: { name: "ask" },
        auto: state.autoLabel ? { name: "auto" } : null,
        refs: { nodes: [] },
        issues: {
          pageInfo: { hasNextPage: end < open.length, endCursor: String(end) },
          nodes: open.slice(start, end).map((i) => ({
            number: i.number,
            title: i.title,
            url: urlOf(i.number),
            body: i.body,
            author: authorOf(state, i),
            parent: i.parent === undefined ? null : parentOf(state, i.parent),
            labels: namesOf(labelsIn(i)),
            assignees: loginsOf(i.assignees),
            blockedBy: {
              nodes: i.blockedBy.map((n) => ({ number: n, state: issueIn(state, n).state })),
            },
            comments: {
              nodes: [
                ...i.comments.map((body, k) => ({ databaseId: k + 1, body })),
                ...notesOn(state, i.number).map(({ id, body }) => ({ databaseId: id, body })),
              ],
            },
          })),
        },
      },
    },
  };
};

const LONG_AGO = "2026-01-01T00:00:00Z";

const issuesByAlias = (
  state: FakeState,
  query: string,
): { readonly repository: unknown; readonly errors: readonly unknown[] } => {
  const asked = [...query.matchAll(/i([0-9]+): issue/gu)].map((found) => {
    const n = Number(found[1]);
    return { alias: `i${n}`, issue: state.issues.find((i) => i.number === n) };
  });
  return {
    repository: Object.fromEntries(
      asked.map(({ alias, issue }) => [
        alias,
        issue === undefined
          ? null
          : {
              number: issue.number,
              url: urlOf(issue.number),
              state: issue.state,
              closedAt: issue.closedAt,
              assignees: loginsOf(issue.assignees),
              labels: namesOf(issue.labels),
              subIssues: {
                nodes: state.issues
                  .filter((i) => i.parent === issue.number)
                  .map((i) => ({
                    state: i.state,
                    createdAt: i.createdAt ?? LONG_AGO,
                    author: { login: i.author ?? state.login },
                    labels: namesOf(i.labels),
                  })),
              },
              comments: {
                nodes: notesOn(state, issue.number).map(({ id, login, body, created_at }) => ({
                  url: `${urlOf(issue.number)}#issuecomment-${id}`,
                  body,
                  createdAt: created_at,
                  author: { login },
                })),
              },
              closedByPullRequestsReferences: { nodes: issue.prs },
            },
      ]),
    ),
    errors: asked.flatMap(({ alias, issue }) =>
      issue === undefined ? [{ type: "NOT_FOUND", path: ["repository", alias] }] : [],
    ),
  };
};

const now = (): string => new Date().toISOString();

const ghAnswer = (call: FakeCall): FakeAnswer => {
  const { args } = call;
  const { state, say, out, done } = opened("gh", call);
  const said = args.join(" ");
  const [command, verb, third = ""] = args;
  const query = fieldOf(args, "query");
  const byNo = (n: number): FakeIssue => issueIn(state, n);
  const unexpected = (): FakeAnswer => done(1, `fake gh: unexpected ${said}\n`);
  const addNote = (issue: number, body: string): number => {
    const id = state.nextNote;
    const at = now();
    state.notes.push({ id, issue, login: state.login, body, created_at: at, updated_at: at });
    state.nextNote += 1;
    return id;
  };
  if (
    state.releaseApplied !== null &&
    said === "issue edit 5 --remove-assignee me --remove-label driving"
  ) {
    const issue = byNo(5);
    if (state.releaseApplied !== "driving") {
      issue.assignees = [];
    }
    if (state.releaseApplied !== "assignee") {
      issue.labels = issue.labels.filter((label) => label !== "driving");
    }
    state.releaseApplied = null;
    return done(1, "HTTP 502\n");
  }
  const once = listOf(state.failsOnce);
  if ([...once, ...listOf(state.failsAlways)].some((pattern) => matches(said, pattern))) {
    state.failsOnce = once.filter((pattern) => !matches(said, pattern));
    return done(1, "HTTP 502\n");
  }
  if (said === "auth status") {
    return state.auth ? done() : done(1, "You are not logged into any GitHub hosts.\n");
  }
  if (said === "repo view --json nameWithOwner") {
    out({ nameWithOwner: "o/r" });
    return done();
  }
  if (said === "repo view --json nameWithOwner --jq .nameWithOwner") {
    say("o/r\n");
    return done();
  }
  if (said === "api user --jq .login") {
    say(`${state.login}\n`);
    return done();
  }
  if (command === "api" && query.includes("issues(states:OPEN")) {
    out(openIssues(state, fieldOf(args, "after")));
    return done();
  }
  if (command === "api" && query.includes(": collaborators(")) {
    out({ data: { repository: collaborators(state, args) } });
    return done();
  }
  if (command === "api" && query.includes("closedByPullRequestsReferences")) {
    const { repository, errors } = issuesByAlias(state, query);
    out({ data: { repository }, ...(errors.length === 0 ? {} : { errors }) });
    return done(errors.length === 0 ? 0 : 1);
  }
  if (command === "api" && query.includes("ro: ref(")) {
    out({
      data: {
        repository: {
          ro: { compare: { status: "IDENTICAL" } },
          mo: { totalCount: 0 },
          po: { nodes: [] },
        },
      },
    });
    return done();
  }
  const path = args.find((arg) => arg.startsWith("repos/o/r/")) ?? "";
  const rest = command === "api" ? ISSUE_PATH.exec(path)?.groups : undefined;
  if (rest !== undefined) {
    const method = methodOf(args);
    const body = fieldOf(args, "body");
    const { tail } = rest;
    if (rest["comment"] !== undefined) {
      const id = Number(rest["comment"]);
      if (method === "DELETE") {
        state.notes = state.notes.filter((note) => note.id !== id);
        return done();
      }
      const edited = state.notes.find((note) => note.id === id);
      if (method !== "PATCH" || edited === undefined) {
        return unexpected();
      }
      edited.body = body;
      edited.updated_at = now();
      for (const [announced, reply] of Object.entries(state.replies)) {
        if (!body.includes(`\n${announced}\n`)) {
          continue;
        }
        if (reply.issue !== undefined) {
          Object.assign(byNo(reply.issue.number), reply.issue);
        }
        for (const other of state.notes.filter((note) => note.login === reply.login)) {
          other.body = reply.body ?? other.body;
          other.updated_at = reply.wakes ? edited.updated_at : other.updated_at;
        }
      }
      out({});
      return done();
    }
    const n = Number(rest["issue"]);
    if (tail === "/timeline") {
      const events = args.at(-1)?.includes('"labeled"') ? state.labelEvents : state.timeline;
      for (const event of events[n] ?? []) {
        out(event);
      }
      return done();
    }
    if (tail === "/comments" && method === "GET") {
      for (const { id, login, body: text, created_at, updated_at } of notesOn(state, n)) {
        out({ id, login, body: text, created_at, updated_at });
      }
      return done();
    }
    if (tail === "/comments" && method === "POST") {
      say(`${addNote(n, body)}\n`);
      return done();
    }
    if (tail !== undefined) {
      return unexpected();
    }
    const issue = byNo(n);
    if (method === "PATCH") {
      issue.body = body;
      out({});
      return done();
    }
    out({
      state: issue.state.toLowerCase(),
      labels: issue.labels.map((name) => ({ name })),
      assignees: issue.assignees.map((login) => ({ login })),
    });
    return done();
  }
  if (command === "api" && path.startsWith("repos/o/r/issues?labels=")) {
    const asked = new URLSearchParams(path.split("?")[1]);
    const label = asked.get("labels") ?? "";
    const wanted = asked.get("state")?.toUpperCase();
    for (const issue of state.issues) {
      if (
        issue.labels.includes(label) &&
        issue.state === wanted &&
        !state.unlisted.includes(issue.number)
      ) {
        out(issue.number);
      }
    }
    return done();
  }
  if (command === "issue" && verb === "create") {
    if (state.rivalDashboard !== null) {
      state.issues.push(state.rivalDashboard);
    }
    const n = state.nextIssue;
    state.nextIssue += 1;
    state.issues.push({
      number: n,
      title: valueOf(args, "--title"),
      body: valueOf(args, "--body"),
      labels: [valueOf(args, "--label")],
      assignees: [],
      state: "OPEN",
      closedAt: null,
      blockedBy: [],
      comments: [],
      prs: [],
    });
    say(`${urlOf(n)}\n`);
    return done();
  }
  if (command === "issue" && verb === "reopen") {
    byNo(Number(third)).state = "OPEN";
    return done();
  }
  if (command === "issue" && verb === "close") {
    byNo(Number(third)).state = "CLOSED";
    addNote(Number(third), valueOf(args, "--comment"));
    return done();
  }
  if (command === "issue" && verb === "view") {
    const { number, body } = byNo(Number(third));
    out({ number, url: urlOf(number), body });
    return done();
  }
  if (command === "issue" && verb === "edit") {
    const n = Number(third);
    const issue = byNo(n);
    const listed = (flag: string): readonly string[] =>
      valuesOf(args, flag).flatMap((value) => value.split(","));
    issue.assignees = issue.assignees.filter((a) => !listed("--remove-assignee").includes(a));
    issue.labels = issue.labels.filter((l) => !listed("--remove-label").includes(l));
    for (const login of listed("--add-assignee")) {
      const rival = state.rivals[n];
      const events = [...(state.timeline[n] ?? [])];
      if (rival !== undefined && !issue.assignees.includes(rival)) {
        issue.assignees.push(rival);
        events.push({ id: 1, created_at: "2026-12-01T00:00:00Z", login: rival });
      }
      if (!issue.assignees.includes(login)) {
        issue.assignees.push(login);
      }
      events.push({ id: 100 + events.length, created_at: now(), login });
      state.timeline = { ...state.timeline, [n]: events };
    }
    for (const label of listed("--add-label")) {
      if (!issue.labels.includes(label)) {
        issue.labels.push(label);
      }
    }
    const change = state.changesAfter[said];
    if (change !== undefined) {
      Object.assign(issue, change.issue);
      if (change.timeline !== undefined) {
        state.timeline = { ...state.timeline, [n]: change.timeline };
      }
    }
    return done();
  }
  if (command === "label" && verb === "create") {
    if (third === "auto" && !state.autoLabel) {
      state.autoLabel = true;
      return done();
    }
    return done(1, "label already exists\n");
  }
  if (command === "pr" && verb === "list") {
    out(
      args.includes("merged")
        ? state.merged
        : state.openPrs
            .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
            .slice(0, Number(valueOf(args, "--limit"))),
    );
    return done();
  }
  if (command === "pr" && verb === "close") {
    const pr = state.openPrs.find((one) => one.number === Number(third));
    if (pr === undefined) {
      return unexpected();
    }
    pr.state = "CLOSED";
    return done();
  }
  return unexpected();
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

const claude: Fake = (call) => {
  const { state, out, done } = opened("claude", call);
  const { usage, plugin } = state;
  const [command, verb] = call.args;
  if (command === "plugin" && verb === "update" && plugin !== null) {
    state.plugin = { ...plugin, versions: [plugin.update.gives] };
    return { ...done(plugin.update.code), stdout: plugin.update.stdout };
  }
  if (command === "plugin" && verb === "list") {
    if (state.skillPlugins === "unreadable") {
      return done(1, "no list\n");
    }
    const [version = "", ...later] = plugin?.versions ?? [];
    if (plugin !== null) {
      state.plugin = { ...plugin, versions: later.length === 0 ? [version] : later };
    }
    out([
      ...(plugin === null
        ? []
        : [
            {
              id: "drive-issues@annetaan",
              version,
              scope: "user",
              enabled: true,
              installPath: join(plugin.copies, version),
            },
          ]),
      ...Object.entries(state.skillPlugins).map(([name, installPath]) => ({
        id: `${name}@market`,
        version: "1.0.0",
        scope: "user",
        enabled: true,
        installPath,
      })),
    ]);
    return done();
  }
  if (!call.args.includes("haiku") || usage === null) {
    return done(1);
  }
  const nowSeconds = Math.floor(Date.now() / 1000);
  out({
    type: "rate_limit_event",
    rate_limit_info: {
      status: "allowed",
      unifiedWindows: {
        ...(usage.used === null
          ? {}
          : {
              five_hour: { utilization: usage.used / 100, resetsAt: nowSeconds + usage.resetsIn },
            }),
        seven_day: {
          utilization: usage.weekUsed / 100,
          resetsAt: nowSeconds + usage.weekResetsIn,
        },
      },
    },
  });
  return done();
};

const pmset: Fake = (call) => {
  const { state, say, done } = opened("pmset", call);
  const said = call.args.join(" ");
  if (state.mac === null) {
    return done(1);
  }
  if (said === "-g custom") {
    say(
      `Battery Power:\n sleep                5\nAC Power:\n sleep                ${state.mac.sleep}\n`,
    );
    return done();
  }
  if (said === "-g batt") {
    say(`Now drawing from '${state.mac.power === "ac" ? "AC Power" : "Battery Power"}'\n`);
    return done();
  }
  return done(1);
};

export const fakes: Fakes = { "herdr-app": herdrApp, hc, gh, claude, pmset };
