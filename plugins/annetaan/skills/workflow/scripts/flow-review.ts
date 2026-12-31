import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { git, run } from "../../../scripts/command.ts";
import { isFile } from "../../../scripts/fs.ts";
import {
  diffLines,
  headingsOf,
  type Mention,
  phraseHits,
  retiredNames,
} from "../../../scripts/pure/mentions.ts";
import { DIGIT } from "../../../scripts/pure/text.ts";
import { Failure, stop, Stopped, UsageError, type StatusObject } from "../../../scripts/status.ts";
import { runSeat } from "../../../scripts/seats.ts";
import {
  LEVEL_SEATS,
  levelSeats,
  withFallback,
  type Level,
  type Seat,
} from "../../../scripts/pure/agent-table.ts";
import {
  DESIGN,
  designReasons,
  OPTIONS,
  optionsReasons,
} from "../../../scripts/pure/approaches.ts";
import { DECISIONS } from "../../../scripts/pure/decisions-file.ts";
import {
  DISAGREE,
  draftText,
  droppedLine,
  fields,
  lintReasons,
  nothingToJudge,
  MENTIONS_FILE,
  parseReview,
  planReasons,
  printed,
  raisedBlock,
  runArgs,
  scopeState,
  section,
  type Block,
  type LintReason,
  type RunArgs,
  type Scope,
} from "../../../scripts/pure/review-file.ts";
import {
  emptyJudgement,
  evidenceWanted,
  judgementFault,
  parseJudgement,
  roundText,
  seatsLine,
  type JudgementFault,
} from "./pure/round-file.ts";
import {
  normPath,
  PLAN,
  currentRun,
  updatePhases,
  mdFiles,
  workdirReview,
  decisionsIn,
} from "../../../scripts/flow-run.ts";
import { writePrompt } from "./flow-prompts.ts";

const trackedMd = (wt: string): readonly (readonly [string, string])[] =>
  git(wt, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.md"])
    .split("\0")
    .filter((rel) => rel !== "" && isFile(join(wt, rel)))
    .toSorted()
    .map((rel) => [rel, readFileSync(join(wt, rel), "utf8")] as const);

export const find = (wt: string, phrases: readonly string[]): StatusObject => {
  const files = trackedMd(wt);
  return { status: "ok", hits: phrases.flatMap((phrase) => phraseHits(phrase, files)) };
};

const mentionsFile = (workdir: string): readonly (readonly [string, string])[] =>
  isFile(join(workdir, MENTIONS_FILE))
    ? [[MENTIONS_FILE, readFileSync(join(workdir, MENTIONS_FILE), "utf8")]]
    : [];

export const mentions = (wt: string): StatusObject => {
  const { workdir, record: runRecord } = currentRun(wt);
  const diff = diffLines(
    git(wt, ["diff", "--no-color", "--no-ext-diff", "--no-renames", "-U0", runRecord.start, "--"]),
    (path) => git(wt, ["show", `${runRecord.start}:${path}`]),
  );
  const files = trackedMd(wt);
  const inCode = (name: string): boolean =>
    run(["git", "-C", wt, "grep", "-q", "--untracked", "-F", "-e", name, "--", ":!*.md"]).code ===
    0;
  const names = retiredNames(diff, new Set(files.flatMap(([, text]) => headingsOf(text))), inCode);
  const hits = names.flatMap((name) =>
    phraseHits(name, files).map(({ path, line, text }): Mention => ({ name, path, line, text })),
  );
  const file = join(workdir, MENTIONS_FILE);
  writeFileSync(file, `${JSON.stringify(hits, null, 2)}\n`);
  return { status: "ok", names, hits, file };
};

const TEXT_LINTS: ReadonlyMap<string, (text: string) => readonly LintReason[]> = new Map([
  [PLAN, planReasons],
  [DESIGN, designReasons],
  [OPTIONS, optionsReasons],
]);

export const lint = (path: string): StatusObject => {
  if (!isFile(path)) {
    stop("no-file", `${path} is no file`);
  }
  const name = basename(path);
  const lintOfText = TEXT_LINTS.get(name);
  const found =
    name === DECISIONS
      ? { kind: "decisions", reasons: decisionsIn(path).reasons }
      : lintOfText !== undefined
        ? { kind: basename(path, ".md"), reasons: lintOfText(readFileSync(path, "utf8")) }
        : lintReasons(
            Object.fromEntries([
              ...mdFiles(dirname(path), "review"),
              ...mentionsFile(dirname(dirname(path))),
            ]),
            `review/${basename(path)}`,
          );
  return { status: "ok", ok: found.reasons.length === 0, kind: found.kind, reasons: found.reasons };
};

const commandOf = (block: Block): { readonly command: string; readonly args: RunArgs | null } => {
  const got = fields(block, ["Command"])["Command"] ?? [];
  const text = got[0] ?? "";
  const quoted = got.length === 1 && text.length > 1 && text.startsWith("`") && text.endsWith("`");
  return quoted
    ? { command: text.slice(1, -1), args: runArgs(text.slice(1, -1)) }
    : { command: text, args: null };
};

const rerun = (args: RunArgs): StatusObject => runSeat(normPath(args.wt), args.seat, args.probe);

const TITLE_NUMBER = new RegExp(`^### (?:${DIGIT}+\\. )?`, "u");

const fallbackSeats = (level: Level, named: readonly Seat[]): ReadonlySet<Seat> => {
  const allowed = levelSeats(level).filter((seat) => {
    const pair = LEVEL_SEATS[level][seat];
    return pair !== undefined && withFallback(pair[0], pair[1]).fallback !== null;
  });
  const found = allowed.filter((seat) => named.includes(seat));
  if (found.length !== named.length) {
    throw new UsageError(
      `--fallback names a seat of level ${level} that has a fallback, once each: ${allowed.join(", ") || "none"}`,
    );
  }
  return new Set(found);
};

const judgeEmpty = (
  wt: string,
  workdir: string,
  scope: Scope,
  r: number,
  seats: string,
): StatusObject => {
  const path = join(workdir, "drafts", `${scope}-round-${r}-judgement.md`);
  writeFileSync(path, emptyJudgement(seats));
  try {
    return round(wt, scope, path);
  } catch (error) {
    if (error instanceof Stopped) {
      return error.fields;
    }
    throw error;
  }
};

export const verify = (wt: string, scope: Scope, named: readonly Seat[]): StatusObject => {
  const { workdir, record } = currentRun(wt);
  const fallbacks = fallbackSeats(record.level, named);
  const dir = workdirReview(workdir);
  const state = scopeState(dir, scope);
  const r = state.round;
  const earlier: Record<string, unknown>[] = [];
  const added: Record<string, unknown>[] = [];
  const dropped: Record<string, unknown>[] = [];
  const dropouts: Seat[] = [];
  const earlierLines: string[] = [];
  const newBlocks: string[] = [];
  const droppedLines: string[] = [];
  for (const finding of state.open) {
    const id = finding.id;
    const { command, args } = commandOf(raisedBlock(dir, scope, id));
    if (args === null) {
      throw new Failure(`${id} could not be run again: its Command is not one flow.sh run line`);
    }
    const result = rerun(args);
    if (result.status === "stop") {
      throw new Failure(`${id} could not be run again: ${String(result["message"])}`);
    }
    const exit = Number(result["exit"]);
    const output = String(result["output"]);
    const word = exit === 0 ? "resolved" : finding.stood > 0 ? "stands again" : "stands";
    earlierLines.push(
      `- ${id} ${word}: ran: \`${command}\`; saw: ${printed({ exit, output })}${finding.reply === "disagree" ? DISAGREE : ""}`,
    );
    earlier.push({ id, command, exit, output, state: word, reply: finding.reply });
  }
  for (const seat of levelSeats(record.level)) {
    const key = `review/${scope}-round-${r}-${seat}.md`;
    if (dir[key] === undefined) {
      dropouts.push(seat);
      droppedLines.push(`- ${seat}: no seat file`);
      continue;
    }
    const gone = new Map<string, number[]>();
    section(parseReview(dir, key), "Findings").blocks.forEach((block, i) => {
      const number = i + 1;
      const title = (block[0] ?? "").replace(TITLE_NUMBER, "");
      const { command, args } = commandOf(block);
      let why: string | null;
      let result: StatusObject | null = null;
      if (args === null) {
        why = "command";
      } else {
        result = rerun(args);
        why =
          result.status === "stop"
            ? String(result["reason"])
            : Number(result["exit"]) === 0
              ? "exit-0"
              : null;
      }
      if (why !== null || result === null) {
        const reason = why ?? "command";
        gone.set(reason, [...(gone.get(reason) ?? []), number]);
        dropped.push({ seat, number, title, command, why: reason });
        return;
      }
      const id = `R${r}.${added.length + 1}`;
      const exit = Number(result["exit"]);
      const output = String(result["output"]);
      added.push({ id, seat, number, title, command, exit, output });
      newBlocks.push(
        `### ${id} ${title}\n\nFound by: ${seat}\nCommand: \`${command}\`\nPrinted: ${printed({ exit, output })}`,
      );
    });
    const lines = [...gone].map(([why, numbers]) => droppedLine(seat, why, numbers));
    droppedLines.push(...(lines.length > 0 ? lines : [`- ${seat}: none`]));
  }
  const draft = join(workdir, "drafts", `${scope}-round-${r}.md`);
  mkdirSync(dirname(draft), { recursive: true });
  writeFileSync(draft, draftText(scope, r, earlierLines, newBlocks, droppedLines));
  const judged = nothingToJudge(workdirReview(workdir), scope, r, levelSeats(record.level))
    ? judgeEmpty(wt, workdir, scope, r, seatsLine(LEVEL_SEATS[record.level], fallbacks))
    : null;
  return { status: "ok", scope, round: r, draft, dropouts, earlier, new: added, dropped, judged };
};

const judgementStop = (path: string, { line, why, id, fix }: JudgementFault): StatusObject =>
  stop("judgement", `${path} line ${line}: ${why}${id === null ? "" : ` ${id}`} — ${fix}`, {
    line,
    why,
    fix,
  });

export const round = (wt: string, scope: Scope, judgementPath: string): StatusObject => {
  const { workdir, record: runRecord } = currentRun(wt);
  if (!isFile(judgementPath)) {
    throw new Failure(`no such file: ${judgementPath}`);
  }
  const dir = workdirReview(workdir);
  const r = scopeState(dir, scope).round;
  const key = `drafts/${scope}-round-${r}.md`;
  if (dir[key] === undefined) {
    return stop("no-draft", `no draft of round ${r} in ${join(workdir, key)}; run verify first`);
  }
  const draft = parseReview(dir, key);
  const judgement = parseJudgement(readFileSync(judgementPath, "utf8"));
  if ("why" in judgement) {
    return judgementStop(judgementPath, judgement);
  }
  const fault = judgementFault(judgement, draft);
  if (fault !== null) {
    return judgementStop(judgementPath, fault);
  }
  let verdict: "approve" | "changes-requested" = "changes-requested";
  if (judgement.keep.length === 0 && !judgement.earlier.some((entry) => entry.word === "stands")) {
    const wanted = evidenceWanted(dir, scope, r);
    if (wanted !== null) {
      const file = join(workdir, wanted);
      return stop("no-evidence", `approve needs ${file}`, { file });
    }
    verdict = "approve";
  }
  const path = join(workdir, "review", `${scope}-round-${r}.md`);
  writeFileSync(path, roundText(scope, r, draft, judgement, verdict));
  updatePhases(workdir, runRecord, { kind: "round", scope, round: r });
  const after = scopeState(workdirReview(workdir), scope);
  const next = verdict === "approve" ? "commit" : "respond";
  return {
    status: "ok",
    round: path,
    verdict,
    open: after.open.map((finding) => finding.id),
    cap: after.cap,
    prompt: after.cap ? null : writePrompt(wt, { kind: next, scope }),
  };
};
