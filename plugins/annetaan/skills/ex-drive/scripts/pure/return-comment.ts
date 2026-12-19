import { stripVTControlCharacters } from "node:util";
import { DRIVE_MARKER } from "../../../../scripts/pure/comment-markers.ts";
import type { DashboardComment } from "../../../../scripts/pure/dashboards.ts";
import { sameLogin } from "./claim.ts";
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

export const EXCERPT_LINES = 40;

export type ReturnOutcome = "asks" | "error" | "ended" | "exited";

type Impossible = { readonly reason: string; readonly check: string };

export type ReturnContext = {
  readonly outcome: ReturnOutcome;
  readonly kind: "workflow" | "pj-auto";
  readonly prs: readonly PrRef[];
  readonly unansweredQuestions: string | null;
  readonly notApproved: string | null;
  readonly impossible: Impossible | null;
  readonly terminalExcerpt: string | null;
};

export type ReturnSources = {
  readonly prs: readonly PrRef[];
  readonly designMd: string | null;
  readonly notApproved: string | null;
  readonly impossible: Impossible | null;
  readonly screen: string | null;
};

const HEADING = /^(#+) /u;

const QUESTION = /^### /u;

export const extractUnansweredQuestions = (designMd: string): string | null => {
  const lines = designMd.split("\n");
  const at = lines.findIndex((line) => /^#+ .*Open questions/u.test(line));
  if (at === -1) {
    return null;
  }
  const level = HEADING.exec(lines[at] ?? "")?.[1]?.length ?? 0;
  const rest = lines.slice(at + 1);
  const stop = rest.findIndex((line) => {
    const depth = HEADING.exec(line)?.[1]?.length;
    return depth !== undefined && depth <= level;
  });
  const section = stop === -1 ? rest : rest.slice(0, stop);
  const starts = section.flatMap((line, i) => (QUESTION.test(line) ? [i] : []));
  const blocks: readonly (readonly string[])[] = starts.map((from, k) =>
    section.slice(from, starts[k + 1] ?? section.length),
  );
  const kept = blocks
    .filter((block) => !block.some((line) => line.startsWith("Answered:")))
    .map((block) => block.join("\n").trim());
  return kept.length === 0 ? null : kept.join("\n\n");
};

export const formatTerminalExcerpt = (screenText: string, maxLines: number): string | null => {
  const lines = stripVTControlCharacters(screenText)
    .split("\n")
    .map((line) => line.trimEnd());
  const first = lines.findIndex((line) => line !== "");
  if (first === -1) {
    return null;
  }
  const last = lines.findLastIndex((line) => line !== "");
  return lines
    .slice(first, last + 1)
    .slice(-maxLines)
    .join("\n");
};

export const returnContextOf = (
  outcome: ReturnOutcome,
  kind: "workflow" | "pj-auto",
  sources: ReturnSources,
): ReturnContext => {
  const prs = sources.prs.filter((pr) => pr.state === "OPEN");
  const excerpt =
    sources.screen === null ? null : formatTerminalExcerpt(sources.screen, EXCERPT_LINES);
  const none = { unansweredQuestions: null, notApproved: null, impossible: null };
  const base = { outcome, kind, prs, terminalExcerpt: excerpt };
  switch (outcome) {
    case "asks":
      return {
        ...base,
        ...none,
        unansweredQuestions:
          sources.designMd === null ? null : extractUnansweredQuestions(sources.designMd),
      };
    case "ended":
      if (kind === "pj-auto") {
        return { ...base, ...none };
      }
      return prs.some((pr) => pr.draft)
        ? {
            ...base,
            ...none,
            notApproved: sources.notApproved,
            terminalExcerpt: sources.notApproved === null ? excerpt : null,
          }
        : { ...base, ...none, impossible: sources.impossible };
    case "error":
      return { ...base, ...none, impossible: sources.impossible };
    case "exited":
      return {
        ...base,
        ...none,
        notApproved: sources.notApproved,
        impossible: sources.impossible,
      };
  }
};

const SENTENCES: Readonly<Record<ReturnOutcome, string>> = {
  asks: "It waits on an answer only you can give.",
  error: "It hit an error.",
  ended: "It ended without merging.",
  exited: "Claude Code exited while the issue was still open.",
};

const CLOSING =
  "Answer here or update the issue body, then remove the `ask` label, and a drive picks the issue up again.";

const fenceOf = (text: string): string => {
  const longest = Math.max(0, ...[...text.matchAll(/`+/gu)].map((m) => m[0].length));
  return "`".repeat(Math.max(3, longest + 1));
};

type Part = {
  readonly heading: string;
  readonly content: string;
  readonly keep: "start" | "end";
  readonly fence: boolean;
};

const leftOut = (k: number): string => `… (${k} characters left out)`;

const SEP = "\n\n";

const partText = (part: Part, content: string): string => {
  const fence = fenceOf(part.content);
  return `${SEP}### ${part.heading}${SEP}${part.fence ? `${fence}\n${content}\n${fence}` : content}`;
};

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
  const content = part.keep === "start" ? part.content.slice(0, kept) : part.content.slice(-kept);
  return `${partText(part, content)}${SEP}${leftOut(k)}`;
};

export const renderReturnComment = (
  ctx: ReturnContext,
  maxChars: number = MAX_COMMENT_CHARS,
): string => {
  const head = [
    `${RETURNED_PREFIX} the ${ctx.kind} run stopped.`,
    SENTENCES[ctx.outcome],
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
  const tail = `${SEP}${CLOSING}`;
  const parts: readonly Part[] = [
    ...(ctx.unansweredQuestions === null
      ? []
      : [
          {
            heading: "Open questions",
            content: ctx.unansweredQuestions,
            keep: "start",
            fence: false,
          } as const,
        ]),
    ...(ctx.notApproved === null
      ? []
      : [
          {
            heading: "Review findings left open",
            content: ctx.notApproved,
            keep: "start",
            fence: false,
          } as const,
        ]),
    ...(ctx.terminalExcerpt === null
      ? []
      : [
          {
            heading: "Last lines of the terminal",
            content: ctx.terminalExcerpt,
            keep: "end",
            fence: true,
          } as const,
        ]),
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
