import { splitLines, squeeze } from "./text.ts";

export type AgyResult =
  | Readonly<{ status: "ok"; conversationId: string; text: string }>
  | Readonly<{ status: "unavailable"; reason: string }>
  | Readonly<{ status: "error"; reason: string }>;

export type AgyCommand =
  | Readonly<{ kind: "start"; cwd: string; promptFile: string }>
  | Readonly<{ kind: "resume"; id: string; cwd: string; promptFile: string }>
  | Readonly<{ kind: "usage"; problem: string }>;

const FLAGS: Readonly<Record<"start" | "resume", readonly string[]>> = {
  start: ["--cwd", "--prompt-file"],
  resume: ["--id", "--cwd", "--prompt-file"],
};

const usage = (problem: string): AgyCommand => ({ kind: "usage", problem });

export const parseCommand = (args: readonly string[]): AgyCommand => {
  const [kind, ...rest] = args;
  if (kind === undefined) {
    return usage("");
  }
  if (kind !== "start" && kind !== "resume") {
    return usage(`unknown subcommand ${kind}`);
  }
  const known = FLAGS[kind];
  const values = new Map<string, string>();
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i] ?? "";
    const value = rest[i + 1];
    if (!known.includes(flag)) {
      return usage(`unknown flag ${flag}`);
    }
    if (value === undefined) {
      return usage(`${flag} has no value`);
    }
    if (values.has(flag)) {
      return usage(`${flag} given twice`);
    }
    values.set(flag, value);
  }
  const missing = known.find((flag) => !values.has(flag));
  if (missing !== undefined) {
    return usage(`missing ${missing}`);
  }
  const cwd = values.get("--cwd") ?? "";
  const promptFile = values.get("--prompt-file") ?? "";
  return kind === "start"
    ? { kind, cwd, promptFile }
    : { kind, id: values.get("--id") ?? "", cwd, promptFile };
};

const PREAMBLE =
  "You are running headless in the Antigravity CLI, in place of a Claude Code sub-agent. The role files and the prompt below were written for Claude Code: where they say Read, Grep or Glob, use your own tools for reading and searching files, and where they say Bash, use your shell. Agent, SendMessage and AskUserQuestion do not exist for you. Never use your file-editing tool: this run cannot approve it, so it is denied and the turn ends with no answer. Write files only under the directories the prompt names on its Work directory: and Scratch: lines, and only through shell commands. Your final message is all the caller receives, so end with the text your role asks you to return.";

export const withPreamble = (prompt: string): string => `${PREAMBLE}\n\n${prompt}`;

const OUTPUT_FLAGS: readonly string[] = [
  "--output-format",
  "json",
  "--sandbox",
  "--disable-slash-commands",
];

export const startArgs = (prompt: string): readonly string[] => [
  "-p",
  withPreamble(prompt),
  ...OUTPUT_FLAGS,
];

export const resumeArgs = (id: string, prompt: string): readonly string[] => [
  "-p",
  withPreamble(prompt),
  "-r",
  id,
  ...OUTPUT_FLAGS,
];

type Fields = Readonly<Record<string, unknown>>;

const fields = (value: unknown): Fields | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;

const parsedObject = (text: string): Fields | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  return fields(parsed);
};

const AGY_ERROR = "AGY_ERROR: ";

const agyErrorStatus = (stderr: string): string | null => {
  const line = splitLines(stderr).findLast((each) => each.startsWith(AGY_ERROR));
  if (line === undefined) {
    return null;
  }
  const status = parsedObject(line.slice(AGY_ERROR.length))?.["status"];
  return typeof status === "string" ? status : null;
};

const UNAVAILABLE_STATUSES: ReadonlySet<string> = new Set([
  "UNAUTHENTICATED",
  "RESOURCE_EXHAUSTED",
]);

const filled = (value: unknown): value is string =>
  typeof value === "string" && squeeze(value) !== "";

const deniedActions = (value: unknown): readonly string[] | null => {
  if (!Array.isArray(value) || value.length === 0) {
    return null;
  }
  return value.flatMap((each: unknown) => {
    const action = fields(each)?.["action"];
    return typeof action === "string" ? [action] : [];
  });
};

export const readOutcome = (
  result: Readonly<{ code: number; stdout: string; stderr: string }>,
): AgyResult => {
  const squeezed = squeeze(result.stderr) || `agy exited ${result.code} with no output`;
  const json = parsedObject(result.stdout.trim());
  const status = json?.["status"];
  if (json === null || (status !== "SUCCESS" && status !== "ERROR")) {
    return { status: result.code === 127 ? "unavailable" : "error", reason: squeezed };
  }
  const id = json["conversation_id"];
  const error = json["error"];
  const errorReason = filled(error) ? error : squeezed;
  if (status === "SUCCESS") {
    const response = json["response"];
    if (filled(response)) {
      return { status: "ok", conversationId: typeof id === "string" ? id : "", text: response };
    }
    const denied = deniedActions(json["denied_actions"]);
    if (denied !== null) {
      return { status: "error", reason: `denied: ${denied.join(", ")}` };
    }
    return { status: "error", reason: "agy gave an empty response" };
  }
  const agyStatus = agyErrorStatus(result.stderr);
  if ((agyStatus !== null && UNAVAILABLE_STATUSES.has(agyStatus)) || id === "") {
    return { status: "unavailable", reason: errorReason };
  }
  return { status: "error", reason: errorReason };
};
