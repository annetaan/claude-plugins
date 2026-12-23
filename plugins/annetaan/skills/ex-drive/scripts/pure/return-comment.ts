import { DRIVE_MARKER, STOP_COMMENT } from "../../../../scripts/pure/comment-markers.ts";
import type { DashboardComment } from "../../../../scripts/pure/dashboards.ts";
import { sameLogin } from "./claim.ts";
import type { Run } from "./give-back.ts";
import type { StopKind } from "./herdr.ts";
import type { IssueEnd, PrRef, StopComment } from "./pick.ts";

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

type OwnedComment = StopComment & { readonly login: string | null; readonly body: string };

export const stopCommentOf = (
  comments: readonly OwnedComment[],
  login: string,
): StopComment | null => {
  const found = comments.findLast(
    (comment) => sameLogin(comment.login, login) && comment.body.startsWith(STOP_COMMENT),
  );
  return found === undefined ? null : { url: found.url, createdAtMs: found.createdAtMs };
};

export type ReturnOutcome = "asks" | "error" | "ended" | "exited";

export type ReturnContext = {
  readonly outcome: ReturnOutcome;
  readonly stop: StopKind | null;
  readonly session: string | null;
  readonly prs: readonly PrRef[];
  readonly stopCommentUrl: string | null;
};

export type ReturnSources = {
  readonly prs: readonly PrRef[];
  readonly stopCommentUrl: string | null;
};

export const returnSourcesOf = (
  end: Pick<IssueEnd, "prs" | "stopComment"> | undefined,
  run: Pick<Run, "createdMs">,
): ReturnSources => {
  const comment = end?.stopComment ?? null;
  return {
    prs: end?.prs ?? [],
    stopCommentUrl: comment !== null && comment.createdAtMs >= run.createdMs ? comment.url : null,
  };
};

export const returnContextOf = (
  outcome: ReturnOutcome,
  run: Pick<Run, "stop" | "session">,
  sources: ReturnSources,
): ReturnContext => ({
  outcome,
  stop: run.stop,
  session: run.session,
  prs: sources.prs.filter((pr) => pr.state === "OPEN"),
  stopCommentUrl: sources.stopCommentUrl,
});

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

const sessionLine = (ctx: ReturnContext): string =>
  [
    ctx.session === null
      ? "The run's session is on the machine that ran it."
      : `To open the run's session, run \`claude --resume ${ctx.session}\` in this repository's clone on the machine that ran it.`,
    ...(ctx.stop === "question" && ctx.stopCommentUrl === null
      ? ["The run posted no question on the issue: ask the session what it needs."]
      : []),
  ].join(" ");

const CLOSING =
  "Answer here or update the issue body, then remove the `ask` label, and a drive picks the issue up again.";

export const renderReturnComment = (ctx: ReturnContext): string =>
  [
    `${RETURNED_PREFIX} the run stopped.`,
    ctx.stop === null ? SENTENCES[ctx.outcome] : STOP_SENTENCES[ctx.stop],
    ...(ctx.prs.length === 0
      ? []
      : [
          [
            "Pull requests:",
            ...ctx.prs.map((pr) => `- ${pr.url}${pr.draft ? " (draft)" : ""}`),
          ].join("\n"),
        ]),
    ...(ctx.stopCommentUrl === null ? [] : [`Details: ${ctx.stopCommentUrl}`]),
    sessionLine(ctx),
    CLOSING,
  ].join("\n\n");
