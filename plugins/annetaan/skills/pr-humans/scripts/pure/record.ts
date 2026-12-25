import { RECORD_COMMENT } from "../../../../scripts/pure/comment-markers.ts";

type Login = { readonly login: string } | null;

export type GraphqlComment = { readonly author: Login; readonly body: string | null };

export type RestComment = {
  readonly id: number;
  readonly user: Login;
  readonly body: string | null;
};

export const isRecord = (comment: { readonly body: string | null }): boolean =>
  (comment.body ?? "").startsWith(RECORD_COMMENT);

export const recordBody = (draft: string): string => `${RECORD_COMMENT}\n\n${draft}`;

const loginOf = (who: Login): string | null => (who === null ? null : who.login);

export const recordedBy = (
  comments: readonly GraphqlComment[],
  me: string | null,
): "me" | "other" | null => {
  const records = comments.filter(isRecord);
  if (records.some((comment) => loginOf(comment.author) === me)) {
    return "me";
  }
  return records.length > 0 ? "other" : null;
};

export const previousBody = (
  comments: readonly GraphqlComment[],
  me: string | null,
): string | null => {
  const last = comments.findLast((comment) => isRecord(comment) && loginOf(comment.author) === me);
  return last === undefined ? null : `${(last.body ?? "").slice(RECORD_COMMENT.length).trim()}\n`;
};

export const pickRecord = (
  comments: readonly RestComment[],
  me: string,
): { readonly mine: readonly RestComment[]; readonly others: readonly RestComment[] } => {
  const records = comments.filter(isRecord);
  return {
    mine: records.filter((comment) => loginOf(comment.user) === me),
    others: records.filter((comment) => loginOf(comment.user) !== me),
  };
};
