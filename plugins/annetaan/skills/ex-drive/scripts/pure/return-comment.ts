import { DRIVE_MARKER } from "../../../../scripts/pure/comment-markers.ts";
import type { DashboardComment } from "../../../../scripts/pure/dashboards.ts";
import { sameLogin } from "./claim.ts";
import type { Run } from "./give-back.ts";
import type { StopKind } from "./herdr.ts";
import type { PrRef } from "./pick.ts";

export const RETURNED_PREFIX = `${DRIVE_MARKER} Returned:`;

export const returnedSince = (
  comments: readonly DashboardComment[],
  login: string,
  sinceMs: number,
): boolean =>
  comments.some(
    (comment) =>
      sameLogin(comment.login, login) &&
      comment.body.startsWith(RETURNED_PREFIX) &&
      comment.createdAtMs >= sinceMs,
  );

export const MAX_COMMENT_CHARS = 65_000;

export type ReturnOutcome = "asks" | "error" | "ended" | "exited";

type Impossible = { readonly reason: string; readonly check: string };

export type ReturnContext = {
  readonly outcome: ReturnOutcome;
  readonly kind: Run["kind"];
  readonly stop: StopKind | null;
  readonly session: string | null;
  readonly prs: readonly PrRef[];
  readonly unansweredQuestions: string | null;
  readonly notApproved: string | null;
  readonly impossible: Impossible | null;
};

export type ReturnSources = {
  readonly prs: readonly PrRef[];
  readonly designMd: string | null;
  readonly questionsMd: string | null;
  readonly notApproved: string | null;
  readonly impossible: Impossible | null;
};

const HEADING = /^(#+) /u;

const QUESTION = /^### /u;

const unansweredIn = (lines: readonly string[]): readonly string[] => {
  const starts = lines.flatMap((line, i) => (QUESTION.test(line) ? [i] : []));
  const blocks: readonly (readonly string[])[] = starts.map((from, k) =>
    lines.slice(from, starts[k + 1] ?? lines.length),
  );
  return blocks
    .filter((block) => !block.some((line) => line.startsWith("Answered:")))
    .map((block) => block.join("\n").trim());
};

export const extractUnansweredQuestions = (designMd: string): readonly string[] => {
  const lines = designMd.split("\n");
  const at = lines.findIndex((line) => /^#+ .*Open questions/u.test(line));
  if (at === -1) {
    return [];
  }
  const level = HEADING.exec(lines[at] ?? "")?.[1]?.length ?? 0;
  const rest = lines.slice(at + 1);
  const stop = rest.findIndex((line) => {
    const depth = HEADING.exec(line)?.[1]?.length;
    return depth !== undefined && depth <= level;
  });
  return unansweredIn(stop === -1 ? rest : rest.slice(0, stop));
};

export const returnContextOf = (
  outcome: ReturnOutcome,
  run: Pick<Run, "kind" | "stop" | "session">,
  sources: ReturnSources,
): ReturnContext => {
  const prs = sources.prs.filter((pr) => pr.state === "OPEN");
  const unanswered = [
    ...extractUnansweredQuestions(sources.designMd ?? ""),
    ...unansweredIn((sources.questionsMd ?? "").split("\n")),
  ];
  const base = {
    outcome,
    kind: run.kind,
    stop: run.stop,
    session: run.session,
    prs,
    unansweredQuestions: unanswered.length === 0 ? null : unanswered.join("\n\n"),
    notApproved: null,
    impossible: null,
  };
  switch (outcome) {
    case "asks":
      return base;
    case "ended":
      if (run.kind === "pj-auto") {
        return base;
      }
      return prs.some((pr) => pr.draft)
        ? { ...base, notApproved: sources.notApproved }
        : { ...base, impossible: sources.impossible };
    case "error":
      return { ...base, impossible: sources.impossible };
    case "exited":
      return { ...base, notApproved: sources.notApproved, impossible: sources.impossible };
  }
};

const SENTENCES: Readonly<Record<ReturnOutcome, string>> = {
  asks: "It waits on an answer only you can give.",
  error: "It hit an error.",
  ended: "It ended without merging.",
  exited: "Claude Code exited while the issue was still open.",
};

const STOP_SENTENCES: Readonly<Record<StopKind, string>> = {
  question: "It asked a question.",
  permission: "It waits on a permission for a command or a tool.",
  auth: "It waits on a login to Claude Code.",
  "usage-limit": "It hit an error: the usage limit was reached.",
  asleep: "It hit an error: the computer went to sleep in the middle of an answer.",
  api: "It hit an error: the Claude API failed or did not answer.",
  model: "It hit an error: the model is not available.",
};

const whereTheRestIs = (ctx: ReturnContext): string =>
  [
    ctx.session === null
      ? "The details are in the run's session on the machine that ran it."
      : `The details are in the run's session. To open it, run \`claude --resume ${ctx.session}\` in this repository's clone on the machine that ran it.`,
    ...(ctx.stop === "question" && ctx.unansweredQuestions === null
      ? [
          "The run did not write its question down, and the session may not hold it: ask the session what it needs.",
        ]
      : []),
  ].join(" ");

const CLOSING =
  "Answer here or update the issue body, then remove the `ask` label, and a drive picks the issue up again.";

type Part = { readonly heading: string; readonly content: string };

const leftOut = (k: number): string => `… (${k} characters left out)`;

const SEP = "\n\n";

const partText = (part: Part, content: string): string =>
  `${SEP}### ${part.heading}${SEP}${content}`;

const noteAlone = (part: Part): string =>
  `${SEP}${leftOut(partText(part, part.content).length - SEP.length)}`;

const cutPart = (part: Part, room: number): string => {
  const whole = partText(part, part.content);
  if (whole.length <= room) {
    return whole;
  }
  const overhead = partText(part, "").length + SEP.length;
  const keptFor = (k: number): number =>
    Math.min(part.content.length, Math.max(0, room - overhead - leftOut(k).length));
  let k = part.content.length;
  while (part.content.length - keptFor(k) !== k) {
    k = part.content.length - keptFor(k);
  }
  const kept = part.content.length - k;
  if (kept === 0) {
    return noteAlone(part);
  }
  return `${partText(part, part.content.slice(0, kept))}${SEP}${leftOut(k)}`;
};

export const renderReturnComment = (
  ctx: ReturnContext,
  maxChars: number = MAX_COMMENT_CHARS,
): string => {
  const head = [
    `${RETURNED_PREFIX} the ${ctx.kind} run stopped.`,
    ctx.stop === null ? SENTENCES[ctx.outcome] : STOP_SENTENCES[ctx.stop],
    ...(ctx.prs.length === 0
      ? []
      : [
          [
            "Pull requests:",
            ...ctx.prs.map((pr) => `- ${pr.url}${pr.draft ? " (draft)" : ""}`),
          ].join("\n"),
        ]),
    ...(ctx.impossible === null
      ? []
      : [
          `### Why it stopped${SEP}Reason: \`${ctx.impossible.reason}\`\nCheck: ${ctx.impossible.check}`,
        ]),
  ].join(SEP);
  const tail = `${SEP}${whereTheRestIs(ctx)}${SEP}${CLOSING}`;
  const parts: readonly Part[] = [
    ...(ctx.unansweredQuestions === null
      ? []
      : [{ heading: "Open questions", content: ctx.unansweredQuestions }]),
    ...(ctx.notApproved === null
      ? []
      : [{ heading: "Review findings left open", content: ctx.notApproved }]),
  ];
  const whole = `${head}${parts.map((part) => partText(part, part.content)).join("")}${tail}`;
  if (whole.length <= maxChars) {
    return whole;
  }
  let room = maxChars - head.length - tail.length;
  let middle = "";
  for (const [i, part] of parts.entries()) {
    const reserve = parts.slice(i + 1).reduce((sum, later) => sum + noteAlone(later).length, 0);
    const text = cutPart(part, room - reserve);
    middle += text;
    room -= text.length;
  }
  return `${head}${middle}${tail}`.slice(0, maxChars);
};
