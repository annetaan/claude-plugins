import type { Read } from "../../../../scripts/pure/arguments.ts";
import { EXPLANATION } from "../../../../scripts/pure/comment-markers.ts";
import { squeeze } from "../../../../scripts/pure/text.ts";

export type Material = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly state: string;
  readonly body: string;
};

export type IssueComment = {
  readonly body: string;
  readonly url: string;
  readonly viewerDidAuthor: boolean;
};

export type DecisionIssue = Material & { readonly comments: readonly IssueComment[] };

export type WrittenBy = { readonly plugin: string; readonly explanation: number };

export type ClosedIssue = {
  readonly number: number;
  readonly url: string;
  readonly repository: { readonly name: string; readonly owner: { readonly login: string } };
};

export type Answer = { readonly verdict: "close" | "look"; readonly line: string };

export const PAGE_WIDTH = 480;
export const SCALE = 2;
export const MEASURING_HEIGHT = 200;
export const MAX_HEIGHT = 8000;

export const PAGE = "explanation.html";
export const IMAGE = "explanation.png";

export const ANSWER_SCHEMA = JSON.stringify({
  type: "object",
  properties: { verdict: { enum: ["close", "look"] }, line: { type: "string" } },
  required: ["verdict", "line"],
  additionalProperties: false,
});

const FILTER = /^(filter\..+)\.[^.]+$/su;

export const asCommitted = (settings: readonly string[]): readonly string[] => {
  const filters = new Set(settings.flatMap((setting) => FILTER.exec(setting)?.[1] ?? []));
  return [
    "core.symlinks=false",
    "core.autocrlf=false",
    ...[...filters].flatMap((filter) => [
      `${filter}.smudge=`,
      `${filter}.process=`,
      `${filter}.required=false`,
    ]),
  ];
};

const PULL_REQUEST = /^Pull request: #([1-9][0-9]*)$/mu;

export const pullRequestOf = (body: string): number | null => {
  const found = PULL_REQUEST.exec(body)?.[1];
  return found === undefined ? null : Number(found);
};

export const materialText = ({ number, title, url, state, body }: Material): string =>
  `# #${number} ${title}\n\n${url}\nState: ${state}\n\n${body}\n`;

export const sourceIssuesOf = (
  closed: readonly ClosedIssue[],
  nameWithOwner: string,
): readonly ClosedIssue[] =>
  closed.filter(
    ({ repository }) => `${repository.owner.login}/${repository.name}` === nameWithOwner,
  );

export const answerOf = ({ verdict, line }: Answer): Answer => ({ verdict, line: squeeze(line) });

const FIRST_WORDS: Readonly<Record<Answer["verdict"], string>> = {
  close: "Safe to close",
  look: "Please look",
};

export const altOf = (issue: number): string => `Picture explanation of issue ${issue}`;

export const commentOf = (issue: number, answer: Answer, by: WrittenBy): string =>
  `${EXPLANATION} ${FIRST_WORDS[answer.verdict]}: ${answer.line.replaceAll("@", "@​")}

![${altOf(issue)}](./${IMAGE})

annetaan ${by.plugin} / explain-decision ${by.explanation}
`;

const WRITTEN_BY = /^annetaan .+ \/ explain-decision (\d+)$/u;

export const writtenVersionOf = (body: string): number | null => {
  const last = body.trimEnd().split(/\r?\n/u).at(-1) ?? "";
  const version = WRITTEN_BY.exec(last)?.[1];
  return version === undefined ? null : Number(version);
};

const isExplanation = ({ body }: IssueComment): boolean =>
  body.startsWith(EXPLANATION) && body.includes("](https://");

export const hasExplanation = (issue: DecisionIssue): boolean => issue.comments.some(isExplanation);

const isCurrent = (comment: IssueComment, version: number): boolean =>
  isExplanation(comment) && (writtenVersionOf(comment.body) ?? -1) >= version;

export type Selection =
  | { readonly kind: "all" }
  | { readonly kind: "issue"; readonly number: number }
  | { readonly kind: "limit"; readonly count: number; readonly from: "old" | "latest" };

const WHOLE = "[1-9][0-9]*";

export const selectionOf = (words: readonly string[]): Read<Selection> => {
  const refused = { problem: `not a selection: ${words.join(" ")}` };
  const [first, second, ...rest] = words;
  if (first === undefined) {
    return { value: { kind: "all" } };
  }
  if (rest.length > 0) {
    return refused;
  }
  const issue = new RegExp(`^#(${WHOLE})$`, "u").exec(first);
  const limit = new RegExp(`^limit=(${WHOLE})$`, "u").exec(first);
  if (second === undefined && first === "all") {
    return { value: { kind: "all" } };
  }
  if (second === undefined && issue !== null) {
    return { value: { kind: "issue", number: Number(issue[1]) } };
  }
  if (limit !== null && (second === undefined || second === "old" || second === "latest")) {
    return { value: { kind: "limit", count: Number(limit[1]), from: second ?? "old" } };
  }
  return refused;
};

const waitingOf = (issues: readonly DecisionIssue[], version: number): readonly DecisionIssue[] =>
  issues
    .filter((issue) => !issue.comments.some((comment) => isCurrent(comment, version)))
    .toSorted((a, b) => a.number - b.number);

export const takenOf = (
  issues: readonly DecisionIssue[],
  selection: Selection,
  version: number,
): readonly DecisionIssue[] => {
  switch (selection.kind) {
    case "all":
      return waitingOf(issues, version);
    case "issue":
      return issues.filter((issue) => issue.number === selection.number);
    case "limit": {
      const waiting = waitingOf(issues, version);
      return (selection.from === "old" ? waiting : waiting.toReversed()).slice(0, selection.count);
    }
  }
};

export const nextOf = (
  issues: readonly DecisionIssue[],
  selection: Selection,
  version: number,
  handled: readonly number[],
): DecisionIssue | undefined =>
  selection.kind === "limit" && handled.length >= selection.count
    ? undefined
    : takenOf(
        issues.filter((issue) => !handled.includes(issue.number)),
        selection,
        version,
      )[0];

export type Leftover = { readonly number: number; readonly url: string };

const leftoversIn = (issue: DecisionIssue, version: number): readonly Leftover[] => {
  const own = issue.comments.filter(
    (comment) => comment.viewerDidAuthor && comment.body.startsWith(EXPLANATION),
  );
  const kept = own.findLast((comment) => isCurrent(comment, version));
  return kept === undefined
    ? []
    : own
        .filter((comment) => comment !== kept)
        .map((comment) => ({ number: issue.number, url: comment.url }));
};

export const leftoversOf = (
  issues: readonly DecisionIssue[],
  selection: Selection,
  version: number,
): readonly Leftover[] =>
  issues
    .filter((issue) => selection.kind !== "issue" || issue.number === selection.number)
    .flatMap((issue) => leftoversIn(issue, version));

export const commentIdOf = (url: string): number => Number(url.slice(url.lastIndexOf("-") + 1));

const MEASURE = `onload = () => {
  const page = document.querySelector("iframe").contentDocument;
  document.title = String(Math.max(page.documentElement.scrollHeight, page.body === null ? 0 : page.body.scrollHeight));
};`;

const attribute = (text: string): string => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

export const framedPage = (html: string, height: number): string =>
  `<!DOCTYPE html><title></title><style>body{margin:0}iframe{border:0;display:block}</style><script>${MEASURE}</script><iframe sandbox="allow-same-origin" width="${PAGE_WIDTH}" height="${height}" srcdoc="${attribute(html)}"></iframe>`;

export const pageUrl = (html: string): string =>
  `data:text/html;charset=utf-8;base64,${Buffer.from(html).toString("base64")}`;

export type Measurement =
  | { readonly kind: "fits"; readonly height: number }
  | { readonly kind: "too tall"; readonly height: number }
  | { readonly kind: "not measurable" };

export const measurementOf = (dom: string): Measurement => {
  const height = Number(/<title>(\d+)<\/title>/u.exec(dom)?.[1] ?? 0);
  if (height === 0) {
    return { kind: "not measurable" };
  }
  return { kind: height <= MAX_HEIGHT ? "fits" : "too tall", height };
};

export const isWholeDom = (dom: string): boolean =>
  /<title>[^<]+<\/title>/u.test(dom) && dom.trimEnd().endsWith("</html>");

const PNG_HEAD = "89504e470d0a1a0a0000000d49484452";
const PNG_END = "0000000049454e44ae426082";

const hexOf = (side: number): string => (side * SCALE).toString(16).padStart(8, "0");

export const isWholeImage = (pngHex: string, height: number): boolean =>
  pngHex.startsWith(`${PNG_HEAD}${hexOf(PAGE_WIDTH)}${hexOf(height)}`) && pngHex.endsWith(PNG_END);
