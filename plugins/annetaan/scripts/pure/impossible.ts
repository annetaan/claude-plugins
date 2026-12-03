import { AGENTS, LEVEL_SEATS, SEATS, type ModelEffort } from "./agent-table.ts";
import type { Runner } from "./level-file.ts";
import { squeeze } from "./text.ts";

export const IMPOSSIBLE_FILE = "IMPOSSIBLE.md";

export const IMPOSSIBLE_REASONS = [
  "round-cap",
  "design-failed",
  "plan-broke",
  "decision",
  "blocking",
  "detail",
  "merge-failed",
  "finish-failed",
  "user-stop",
  "agy-failed",
] as const;

export type ImpossibleReason = (typeof IMPOSSIBLE_REASONS)[number];

export type DesignRunner = Runner | "none";

export type ImpossibleEntry = {
  readonly date: string;
  readonly request: string;
  readonly level: string;
  readonly source: string;
  readonly runner: DesignRunner;
  readonly model: string;
  readonly reason: ImpossibleReason;
  readonly check: string;
  readonly missing: string;
  readonly report: string;
};

export type ImpossibleFlags = {
  readonly reason: ImpossibleReason;
  readonly request: string | null;
  readonly check: string | null;
  readonly missing: string | null;
};

export type ModelSignatures = Readonly<Record<string, Readonly<Record<Runner, string>>>>;

const isReason = (word: string): word is ImpossibleReason =>
  (IMPOSSIBLE_REASONS as readonly string[]).includes(word);

const isDesignRunner = (word: string): word is DesignRunner =>
  word === "agy" || word === "claude" || word === "none";

const pairText = ([model, effort]: ModelEffort): string => `${model}/${effort}`;

const agentPair = (agent: string, level: string): string => {
  const pair = AGENTS[agent]?.[level];
  if (pair === undefined) {
    throw new Error(`level ${level} runs no ${agent}`);
  }
  return pairText(pair);
};

export const modelSignature = (level: string, runner: DesignRunner): string => {
  const seats = LEVEL_SEATS[level];
  if (seats === undefined) {
    throw new Error(`no such level: ${level}`);
  }
  const design = runner === "claude" ? agentPair("workflow-design", level) : runner;
  const worker = agentPair("workflow-worker", level);
  const review = SEATS.flatMap((seat) => {
    const pair = seats[seat];
    return pair === undefined ? [] : [pairText(pair)];
  }).join("+");
  return `design=${design}, worker=${worker}, review=${review}`;
};

export const currentSignatures = (): ModelSignatures =>
  Object.fromEntries(
    Object.keys(LEVEL_SEATS).map((level) => [
      level,
      { agy: modelSignature(level, "agy"), claude: modelSignature(level, "claude") },
    ]),
  );

const MISSING: Readonly<Record<string, string>> = {
  vague: "the goal was vague",
  check: "a check was missing",
  model: "the model could not do it",
};

export const expandMissing = (value: string | null): string => {
  const text = squeeze(value ?? "");
  return text === "" ? "-" : (MISSING[text] ?? text);
};

const FLAGS = ["--reason", "--request", "--check", "--missing"] as const;

const isFlag = (word: string): word is (typeof FLAGS)[number] =>
  (FLAGS as readonly string[]).includes(word);

export const impossibleFlags = (args: readonly string[]): ImpossibleFlags | string => {
  const given = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const word = args[i] ?? "";
    if (!isFlag(word)) {
      return `impossible: ${word} is not a flag`;
    }
    if (given.has(word)) {
      return `impossible: ${word} given twice`;
    }
    const value = args[i + 1];
    if (value === undefined) {
      return `impossible: ${word} needs a value`;
    }
    given.set(word, value);
  }
  const reason = given.get("--reason") ?? "";
  if (!isReason(reason)) {
    return `impossible needs --reason ${IMPOSSIBLE_REASONS.join(", ")}`;
  }
  return {
    reason,
    request: given.get("--request") ?? null,
    check: given.get("--check") ?? null,
    missing: given.get("--missing") ?? null,
  };
};

const HEADER = `# Impossible

Runs that stopped without a pull request, one section per run. Rerun one when the level, the runner or the models change.
`;

export const formatImpossibleEntry = (entry: Readonly<ImpossibleEntry>): string =>
  [
    `## ${squeeze(entry.date)} · ${squeeze(entry.request)}`,
    "",
    `- Level: ${squeeze(entry.level)} (${squeeze(entry.source)})`,
    `- Runner: ${entry.runner}`,
    `- Model: ${squeeze(entry.model)}`,
    `- Reason: ${entry.reason}`,
    `- Check: ${squeeze(entry.check)}`,
    `- Missing: ${squeeze(entry.missing)}`,
    `- Report: ${squeeze(entry.report)}`,
    "",
  ].join("\n");

const HEADING = /^## (\d{4}-\d{2}-\d{2}) · (.*)$/u;
const BULLET = /^- (Level|Runner|Model|Reason|Check|Missing|Report): (.*)$/u;
const LEVEL = /^(\S+) \((\S+)\)$/u;

const entryOf = (heading: RegExpExecArray, lines: readonly string[]): ImpossibleEntry | null => {
  const found = new Map<string, string>();
  for (const line of lines) {
    const bullet = BULLET.exec(line);
    if (bullet !== null && !found.has(bullet[1] ?? "")) {
      found.set(bullet[1] ?? "", squeeze(bullet[2] ?? ""));
    }
  }
  const level = LEVEL.exec(found.get("Level") ?? "");
  const runner = found.get("Runner") ?? "";
  const reason = found.get("Reason") ?? "";
  const model = found.get("Model");
  const check = found.get("Check");
  const missing = found.get("Missing");
  const report = found.get("Report");
  if (
    level === null ||
    !isDesignRunner(runner) ||
    !isReason(reason) ||
    model === undefined ||
    check === undefined ||
    missing === undefined ||
    report === undefined
  ) {
    return null;
  }
  return {
    date: heading[1] ?? "",
    request: squeeze(heading[2] ?? ""),
    level: level[1] ?? "",
    source: level[2] ?? "",
    runner,
    model,
    reason,
    check,
    missing,
    report,
  };
};

type Section = { readonly start: number; readonly end: number; readonly lines: readonly string[] };

const sections = (raw: readonly string[]): readonly Section[] => {
  const starts = raw.flatMap((line, i) => (line.startsWith("## ") ? [i] : []));
  return starts.map((start, k) => {
    const end = starts[k + 1] ?? raw.length;
    return { start, end, lines: raw.slice(start, end).map((line) => line.replace(/\r$/u, "")) };
  });
};

export const parseImpossibleFile = (text: string): readonly ImpossibleEntry[] =>
  sections(text.split("\n")).flatMap((part): readonly ImpossibleEntry[] => {
    const heading = HEADING.exec(part.lines[0] ?? "");
    const entry = heading === null ? null : entryOf(heading, part.lines.slice(1));
    return entry === null ? [] : [entry];
  });

export const upsertImpossibleEntry = (
  text: string,
  entry: Readonly<ImpossibleEntry>,
): { readonly text: string; readonly action: "appended" | "updated" } => {
  const formatted = formatImpossibleEntry(entry);
  if (text.trim() === "") {
    return { text: `${HEADER}\n${formatted}`, action: "appended" };
  }
  const reportLine = `- Report: ${squeeze(entry.report)}`;
  const raw = text.split("\n");
  const found = sections(raw).find(
    (part) =>
      HEADING.test(part.lines[0] ?? "") && part.lines.some((line) => squeeze(line) === reportLine),
  );
  if (found === undefined) {
    const lead = text.endsWith("\n") ? "" : "\n";
    return { text: `${text}${lead}\n${formatted}`, action: "appended" };
  }
  const before = raw.slice(0, found.start).map((line) => `${line}\n`);
  const after = found.end < raw.length ? `\n${raw.slice(found.end).join("\n")}` : "";
  return { text: `${before.join("")}${formatted}${after}`, action: "updated" };
};

export const olderModelEntries = (
  entries: readonly ImpossibleEntry[],
  level: string,
  runner: Runner,
): readonly ImpossibleEntry[] => {
  const current = modelSignature(level, runner);
  return entries.filter((entry) => entry.model !== current);
};
