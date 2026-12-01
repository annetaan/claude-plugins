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
      isRecord(block) && typeof block["text"] === "string" ? block["text"] : "",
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
  readonly cwd: string;
  readonly at: string;
};

export const endedEntry = (ended: Ended, title: string | null): EndedEntry => ({
  session: ended.log.session,
  title,
  cwd: ended.cwd,
  at: new Date(ended.log.mtimeMs).toISOString(),
});
