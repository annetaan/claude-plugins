import { ROLES, type RoleSpec } from "./role-words-model.ts";

export type SessionLog = {
  readonly path: string;
  readonly agentType?: string;
  readonly description?: string;
  readonly lines: readonly unknown[];
};

export type Read = { readonly path: string; readonly part?: string };

export type Difference = {
  readonly kind: "unclassified" | "not-read" | "always-unread" | "always-partial" | "may-read";
  readonly path: string;
};

export type SessionReads = {
  readonly label: string;
  readonly log: string;
  readonly role: string | null;
  readonly reads: readonly Read[];
  readonly differences: readonly Difference[];
};

type Event = { readonly start: string } | { readonly read: Read };

type Word = { readonly text: string; readonly from: number; readonly to: number };

type Segment = {
  readonly raw: string;
  readonly words: readonly Word[];
  readonly redirect: boolean;
};

const PLUGIN = "plugins/annetaan";
const OPERATORS = ["&&", "||", ";", "|", "\n"] as const;
const COMMAND = /<command-name>\/annetaan:([^<]+)<\/command-name>/g;
const HEREDOC = /(?<!<)<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/;

const recordOf = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

const numberOf = (value: unknown): number | undefined =>
  typeof value === "number" ? value : undefined;

export const keyOf = (path: string): string | undefined => {
  const parts = path.split("/");
  for (const [index, part] of parts.entries()) {
    if (part !== "annetaan") continue;
    const start = [index + 1, index + 2].find((at) =>
      ["skills", "shared"].includes(parts[at] ?? ""),
    );
    if (start === undefined) continue;
    const rest = parts.slice(start).join("/");
    return rest.endsWith(".md") ? `${PLUGIN}/${rest}` : undefined;
  }
  return undefined;
};

const withoutHeredocs = (command: string): string => {
  const kept: string[] = [];
  let end: string | null = null;
  for (const line of command.split("\n")) {
    if (end !== null) {
      if (line.trim() === end) end = null;
      continue;
    }
    kept.push(line);
    end = HEREDOC.exec(line)?.[2] ?? null;
  }
  return kept.join("\n");
};

export const segmentsOf = (command: string): readonly Segment[] => {
  const source = withoutHeredocs(command);
  const segments: Segment[] = [];
  let start = 0;
  let words: Word[] = [];
  let redirect = false;
  let word = "";
  let from = -1;
  let at = 0;
  const endWord = (): void => {
    if (from >= 0) words.push({ text: word, from: from - start, to: at - start });
    word = "";
    from = -1;
  };
  const endSegment = (next: number): void => {
    endWord();
    const raw = source.slice(start, at);
    if (words.length > 0) segments.push({ raw, words, redirect });
    start = next;
    words = [];
    redirect = false;
  };
  while (at < source.length) {
    const char = source[at] ?? "";
    const operator = OPERATORS.find((op) => source.startsWith(op, at));
    if (operator !== undefined) {
      endSegment(at + operator.length);
      at += operator.length;
      continue;
    }
    if (/\s/.test(char)) {
      endWord();
      at += 1;
      continue;
    }
    if (from < 0) from = at;
    if (char === "'") {
      const close = source.indexOf("'", at + 1);
      const to = close < 0 ? source.length : close;
      word += source.slice(at + 1, to);
      at = to + 1;
    } else if (char === '"') {
      at += 1;
      while (at < source.length && source[at] !== '"') {
        if (source[at] === "\\" && at + 1 < source.length) at += 1;
        word += source[at] ?? "";
        at += 1;
      }
      at += 1;
    } else if (char === "\\" && at + 1 < source.length) {
      word += source[at + 1] === "\n" ? "" : (source[at + 1] ?? "");
      at += 2;
    } else {
      if (char === ">") redirect = true;
      word += char;
      at += 1;
    }
  }
  endSegment(source.length);
  return segments;
};

const lines = (from: number, to: number | string): string => `lines ${from}-${to}`;

const headCount = (args: readonly string[]): number => {
  for (const [index, arg] of args.entries()) {
    const joined = /^-n?(\d+)$/.exec(arg);
    if (joined !== null) return Number(joined[1]);
    if (arg === "-n" && /^\d+$/.test(args[index + 1] ?? "")) return Number(args[index + 1]);
  }
  return 10;
};

const segmentReads = ({ raw, words, redirect }: Segment): readonly Read[] => {
  if (redirect) return [];
  const [command, ...rest] = words;
  const args = rest.map(({ text }) => text);
  const paths = rest.flatMap((word) => {
    const path = keyOf(word.text);
    return path === undefined ? [] : [{ path, word }];
  });
  const options = args.filter((arg) => arg.startsWith("-"));
  const script = args.find((arg) => !arg.startsWith("-")) ?? "";
  const whole = (): readonly Read[] => paths.map(({ path }) => ({ path }));
  const part = (text: string): readonly Read[] => paths.map(({ path }) => ({ path, part: text }));
  const asWritten = (): readonly Read[] =>
    paths.map(({ path, word }) => ({
      path,
      part: `${raw.slice(0, word.from).trim()} ${raw.slice(word.to).trim()}`.trim(),
    }));
  switch (command?.text) {
    case "cat":
      return whole();
    case "sed": {
      if (options.some((arg) => arg.startsWith("-i")) || !options.includes("-n")) return [];
      const range = /^(\d+),(\d+)p$/.exec(script);
      if (range !== null) return part(lines(Number(range[1]), Number(range[2])));
      return /^\/.*\/,\/.*\/p$/.test(script) ? asWritten() : [];
    }
    case "head":
      return part(lines(1, headCount(args)));
    case "tail":
      return asWritten();
    case "awk":
      return /^\/.*\/\s*,\s*\/.*\//.test(script) ? asWritten() : [];
    case "grep":
      return options.some((arg) => /^-[A-Za-z]*[ABC]\d*$/.test(arg)) ? asWritten() : [];
    default:
      return [];
  }
};

export const bashReads = (command: string): readonly Read[] =>
  segmentsOf(command).flatMap(segmentReads);

const fileRead = (input: Readonly<Record<string, unknown>>): readonly Read[] => {
  const path = keyOf(textOf(input["file_path"]) ?? "");
  if (path === undefined) return [];
  const offset = numberOf(input["offset"]);
  const limit = numberOf(input["limit"]);
  if (offset === undefined && limit === undefined) return [{ path }];
  const from = offset ?? 1;
  return [{ path, part: lines(from, limit === undefined ? "" : from + limit - 1) }];
};

const toolEvents = (block: unknown): readonly Event[] => {
  const { type, name, input } = recordOf(block);
  if (type !== "tool_use") return [];
  const fields = recordOf(input);
  if (name === "Skill") {
    const skill = textOf(fields["skill"]) ?? "";
    return skill.startsWith("annetaan:") ? [{ start: skill.slice("annetaan:".length) }] : [];
  }
  if (name === "Read") return fileRead(fields).map((read) => ({ read }));
  if (name === "Bash") return bashReads(textOf(fields["command"]) ?? "").map((read) => ({ read }));
  return [];
};

const userEvents = (content: unknown): readonly Event[] => {
  const texts = Array.isArray(content)
    ? content.flatMap((block) => {
        const text = textOf(recordOf(block)["text"]);
        return text === undefined ? [] : [text];
      })
    : [textOf(content) ?? ""];
  return texts.flatMap((text) => [...text.matchAll(COMMAND)].map((m) => ({ start: m[1] ?? "" })));
};

const eventsOf = (lines: readonly unknown[]): readonly Event[] =>
  lines.flatMap((line) => {
    const { type, message } = recordOf(line);
    const { content } = recordOf(message);
    if (type === "user") return userEvents(content);
    if (type === "assistant" && Array.isArray(content)) return content.flatMap(toolEvents);
    return [];
  });

const merged = (reads: readonly Read[]): readonly Read[] => {
  const byPath = new Map<string, { whole: boolean; parts: readonly string[] }>();
  for (const { path, part } of reads) {
    const seen = byPath.get(path) ?? { whole: false, parts: [] };
    byPath.set(path, {
      whole: seen.whole || part === undefined,
      parts: part === undefined || seen.parts.includes(part) ? seen.parts : [...seen.parts, part],
    });
  }
  return [...byPath].map(([path, { whole, parts }]) =>
    whole ? { path } : { path, part: parts.join("; ") },
  );
};

const pick = (candidates: readonly RoleSpec[], reads: readonly Read[]): RoleSpec | null => {
  if (candidates.length === 1) return candidates[0] ?? null;
  const order = reads.map(({ path }) => path);
  const ranked = candidates.flatMap((role) => {
    const at = order.indexOf(role.always[0]?.path ?? "");
    return at < 0 ? [] : [{ role, at }];
  });
  return ranked.toSorted((a, b) => a.at - b.at)[0]?.role ?? null;
};

const unique = (paths: readonly string[]): readonly string[] => [...new Set(paths)];

export const differencesOf = (role: RoleSpec, reads: readonly Read[]): readonly Difference[] => {
  const byPath = new Map(reads.map((read) => [read.path, read]));
  const always = unique(role.always.map(({ path }) => path));
  const may = unique(role.may.map(({ path }) => path)).filter((path) => !always.includes(path));
  const whole = new Set(role.always.flatMap(({ path, sections }) => (sections ? [] : [path])));
  const listed = new Set([role.entry, ...always, ...may, ...role.notRead]);
  const of = (kind: Difference["kind"], paths: readonly string[]): readonly Difference[] =>
    paths.map((path) => ({ kind, path }));
  return [
    ...of(
      "unclassified",
      reads.flatMap(({ path }) => (listed.has(path) ? [] : [path])),
    ),
    ...of(
      "not-read",
      reads.flatMap(({ path }) => (role.notRead.includes(path) ? [path] : [])),
    ),
    ...of(
      "always-unread",
      always.filter((path) => !byPath.has(path)),
    ),
    ...of(
      "always-partial",
      always.filter((path) => whole.has(path) && byPath.get(path)?.part !== undefined),
    ),
    ...of(
      "may-read",
      may.filter((path) => byPath.has(path)),
    ),
  ];
};

const sessionOf = (
  label: string,
  log: string,
  role: RoleSpec | null,
  reads: readonly Read[],
): SessionReads => ({
  label,
  log,
  role: role?.name ?? null,
  reads,
  differences: role === null ? [] : differencesOf(role, reads),
});

const mainSegments = (main: SessionLog, roles: readonly RoleSpec[]): readonly SessionReads[] => {
  const segments: { readonly skill: string; readonly reads: Read[] }[] = [];
  for (const event of eventsOf(main.lines)) {
    if ("start" in event) segments.push({ skill: event.start, reads: [] });
    else segments.at(-1)?.reads.push(event.read);
  }
  return segments.map(({ skill, reads }) => {
    const all = merged(reads);
    const entry = `${PLUGIN}/skills/${skill}/SKILL.md`;
    const candidates = roles.filter((role) => role.entry === entry);
    return sessionOf(`main (annetaan:${skill})`, main.path, pick(candidates, all), all);
  });
};

const subagentReads = (agent: SessionLog, roles: readonly RoleSpec[]): SessionReads => {
  const reads = merged(
    eventsOf(agent.lines).flatMap((event) => ("read" in event ? [event.read] : [])),
  );
  const first = reads[0]?.path;
  const candidates = roles.filter((role) => role.entry === first);
  const label = [agent.agentType ?? "subagent", agent.description]
    .filter((part) => part !== undefined)
    .join(": ");
  return sessionOf(label, agent.path, pick(candidates, reads), reads);
};

export const sessionReads = (
  main: SessionLog,
  subagents: readonly SessionLog[],
  roles: readonly RoleSpec[] = ROLES,
): readonly SessionReads[] => [
  ...mainSegments(main, roles),
  ...subagents
    .toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((agent) => subagentReads(agent, roles)),
];

const listOf = (title: string, items: readonly string[]): string =>
  items.length === 0
    ? `  ${title}: none\n`
    : `  ${title}:\n${items.map((item) => `    ${item}\n`).join("")}`;

export const formatReads = (sessions: readonly SessionReads[]): string =>
  sessions
    .map(
      ({ label, log, role, reads, differences }) =>
        `${label}: ${role ?? "no role in ROLES"} (${log})\n${listOf(
          "reads",
          reads.map(({ path, part }) => (part === undefined ? path : `${path}: ${part}`)),
        )}${
          role === null
            ? ""
            : listOf(
                "differences",
                differences.map(({ kind, path }) => `${kind} ${path}`),
              )
        }`,
    )
    .join("\n");
