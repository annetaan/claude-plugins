import type { CoreTerminalDetail } from "./herdr.ts";

export const encodeProjectDir = (path: string): string => path.replace(/[^A-Za-z0-9]/gu, "-");

export const holdsSessionsOf = (name: string, dir: string): boolean => {
  const encoded = encodeProjectDir(dir);
  return name === encoded || name.startsWith(`${encoded}-`);
};

export const under = (path: string, dir: string): boolean =>
  path === dir || path.startsWith(`${dir}/`);

export type Head = {
  readonly cwd: string | null;
  readonly entrypoint: string | null;
  readonly serve: boolean;
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parsedLine = (line: string): Readonly<Record<string, unknown>> | null => {
  try {
    const parsed: unknown = JSON.parse(line);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const textOf = (content: unknown): string => {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  return content
    .map((block: unknown) =>
      isRecord(block) && block["type"] === "text" && typeof block["text"] === "string"
        ? block["text"]
        : "",
    )
    .join("\n");
};

const isServe = (record: Readonly<Record<string, unknown>>): boolean => {
  if (record["type"] !== "user") {
    return false;
  }
  const message = record["message"];
  const text = isRecord(message) ? textOf(message["content"]) : "";
  return (
    text.includes("<command-name>/annetaan:remote-launcher</command-name>") &&
    text.includes("<command-args>serve</command-args>")
  );
};

const completeLines = (text: string): readonly string[] => text.split("\n").slice(0, -1);

export const headOf = (text: string): Head | null => {
  let serve = false;
  for (const line of completeLines(text)) {
    const record = parsedLine(line);
    if (record === null) {
      continue;
    }
    serve ||= isServe(record);
    const cwd = record["cwd"];
    if (typeof cwd === "string") {
      const entrypoint = record["entrypoint"];
      return { cwd, entrypoint: typeof entrypoint === "string" ? entrypoint : null, serve };
    }
  }
  return null;
};

export const lastTitle = (text: string): string | null => {
  let title: string | null = null;
  for (const line of text.split("\n")) {
    if (!line.includes('"aiTitle"')) {
      continue;
    }
    const value = parsedLine(line)?.["aiTitle"];
    if (typeof value === "string") {
      title = value;
    }
  }
  return title;
};

export const LAST_MESSAGE_LIMIT = 120;

const SKIP_PREFIXES: readonly string[] = [
  "Another Claude session sent a message",
  "<task-notification>",
  "<local-command-",
  "Caveat: The messages below",
  "This session is being continued from a previous conversation",
  "[Request interrupted",
];

const REMINDER = /<system-reminder>.*?<\/system-reminder>/gsu;
const COMMAND_NAME = /<command-name>(.*?)<\/command-name>/su;
const COMMAND_ARGS = /<command-args>(.*?)<\/command-args>/su;
const OPENING_TAG = /^<[a-z-]+>/u;
const TAGGED = /<[^>]+>.*?<\/[^>]+>/gsu;
const OUTSIDE_MARKUP = /[^\s<>]/u;

const markupOnly = (text: string): boolean =>
  text.startsWith("<") && OPENING_TAG.test(text) && !OUTSIDE_MARKUP.test(text.replace(TAGGED, ""));

const oneLine = (text: string): string => {
  const points = Array.from(text.replace(/\s+/gu, " ").trim());
  return points.length > LAST_MESSAGE_LIMIT
    ? `${points.slice(0, LAST_MESSAGE_LIMIT - 1).join("")}…`
    : points.join("");
};

const humanQueued = (attachment: unknown): string => {
  if (
    !isRecord(attachment) ||
    attachment["type"] !== "queued_command" ||
    attachment["commandMode"] !== "prompt"
  ) {
    return "";
  }
  const origin = attachment["origin"];
  const prompt = attachment["prompt"];
  return isRecord(origin) && origin["kind"] === "human" ? textOf(prompt) : "";
};

const spoken = (record: Readonly<Record<string, unknown>>): string => {
  if (Boolean(record["isSidechain"]) || Boolean(record["isMeta"])) {
    return "";
  }
  if (record["type"] === "attachment") {
    return humanQueued(record["attachment"]);
  }
  const message = record["message"];
  return record["type"] === "user" && isRecord(message) ? textOf(message["content"]) : "";
};

const utterance = (record: Readonly<Record<string, unknown>>): string | null => {
  const text = spoken(record).replace(REMINDER, "").trim();
  if (text === "" || SKIP_PREFIXES.some((prefix) => text.startsWith(prefix))) {
    return null;
  }
  const command = COMMAND_NAME.exec(text);
  if (command !== null) {
    const args = COMMAND_ARGS.exec(text)?.[1] ?? "";
    const formatted = `${(command[1] ?? "").trim()} ${args.trim()}`.trim();
    return formatted === "" ? null : oneLine(formatted);
  }
  return markupOnly(text) ? null : oneLine(text);
};

export const lastUserMessage = (text: string): string | null => {
  const lines = text.split(/\r\n|\r|\n/u);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i] ?? "";
    if (!line.includes('"user"') && !line.includes('"queued_command"')) {
      continue;
    }
    const record = parsedLine(line);
    const found = record === null ? null : utterance(record);
    if (found !== null) {
      return found;
    }
  }
  return null;
};

export type RunningAgent = {
  readonly sessionId: string;
  readonly pid: number | null;
  readonly cwd: string | null;
};

export const parseRunningAgents = (raw: unknown): readonly RunningAgent[] =>
  Array.isArray(raw)
    ? raw.flatMap((item: unknown) => {
        if (!isRecord(item) || typeof item["sessionId"] !== "string") {
          return [];
        }
        const pid = item["pid"];
        const cwd = item["cwd"];
        return [
          {
            sessionId: item["sessionId"],
            pid: typeof pid === "number" && Number.isFinite(pid) ? pid : null,
            cwd: typeof cwd === "string" ? cwd : null,
          },
        ];
      })
    : [];

const agentWithPid = (
  pid: number | null | undefined,
  agents: readonly RunningAgent[],
): RunningAgent | null =>
  typeof pid === "number" ? (agents.find((agent) => agent.pid === pid) ?? null) : null;

export const matchAgent = (
  detail: CoreTerminalDetail | null,
  agents: readonly RunningAgent[],
): RunningAgent | null =>
  detail === null
    ? null
    : (agentWithPid(detail.foreground?.pid, agents) ?? agentWithPid(detail.pid, agents));

export type Log = { readonly path: string; readonly session: string; readonly mtimeMs: number };

export const newestFirst = (logs: readonly Log[]): readonly Log[] =>
  logs.toSorted((a, b) => b.mtimeMs - a.mtimeMs);

export type Candidate = {
  readonly log: Log;
  readonly head: Head | null;
  readonly cwdExists: boolean;
};

export type Ended = { readonly log: Log; readonly cwd: string };

export const isEnded = (
  candidate: Candidate,
  dir: string,
  running: ReadonlySet<string>,
): candidate is Candidate & { readonly head: Head & { readonly cwd: string } } => {
  const head = candidate.head;
  return (
    head !== null &&
    head.cwd !== null &&
    under(head.cwd, dir) &&
    head.entrypoint === "cli" &&
    !head.serve &&
    !running.has(candidate.log.session) &&
    candidate.cwdExists
  );
};

export const pickEnded = (
  candidates: Iterable<Candidate>,
  dir: string,
  running: ReadonlySet<string>,
  limit: number,
): readonly Ended[] => {
  const picked: Ended[] = [];
  for (const candidate of candidates) {
    if (isEnded(candidate, dir, running)) {
      picked.push({ log: candidate.log, cwd: candidate.head.cwd });
      if (picked.length >= limit) {
        break;
      }
    }
  }
  return picked;
};

export type EndedEntry = {
  readonly session: string;
  readonly title: string | null;
  readonly lastUserMessage: string | null;
  readonly cwd: string;
  readonly at: string;
};

export const endedEntry = (
  ended: Ended,
  title: string | null,
  lastUserMessage: string | null,
): EndedEntry => ({
  session: ended.log.session,
  title,
  lastUserMessage,
  cwd: ended.cwd,
  at: new Date(ended.log.mtimeMs).toISOString(),
});
