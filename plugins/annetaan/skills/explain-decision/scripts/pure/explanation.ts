import { EXPLANATION } from "../../../../scripts/pure/comment-markers.ts";
import { squeeze } from "../../../../scripts/pure/text.ts";

export type Material = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly state: string;
  readonly body: string;
};

export type DecisionIssue = Material & {
  readonly comments: readonly { readonly body: string }[];
};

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

export const commentOf = (issue: number, answer: Answer): string =>
  `${EXPLANATION} ${FIRST_WORDS[answer.verdict]}: ${answer.line.replaceAll("@", "@​")}

![${altOf(issue)}](./${IMAGE})
`;

const explained = (issue: DecisionIssue): boolean =>
  issue.comments.some(
    (comment) => comment.body.startsWith(EXPLANATION) && comment.body.includes("](https://"),
  );

export type Selection =
  | { readonly kind: "all" }
  | { readonly kind: "issue"; readonly number: number }
  | { readonly kind: "limit"; readonly count: number; readonly from: "old" | "latest" };

const WHOLE = "[1-9][0-9]*";

export const selectionOf = (words: readonly string[]): Selection | null => {
  const [first, second, ...rest] = words;
  if (first === undefined) {
    return { kind: "all" };
  }
  if (rest.length > 0) {
    return null;
  }
  const issue = new RegExp(`^#(${WHOLE})$`, "u").exec(first);
  const limit = new RegExp(`^limit=(${WHOLE})$`, "u").exec(first);
  if (second === undefined && first === "all") {
    return { kind: "all" };
  }
  if (second === undefined && issue !== null) {
    return { kind: "issue", number: Number(issue[1]) };
  }
  if (limit !== null && (second === undefined || second === "old" || second === "latest")) {
    return { kind: "limit", count: Number(limit[1]), from: second ?? "old" };
  }
  return null;
};

const unexplainedOf = (
  issues: readonly DecisionIssue[],
  handled: readonly number[],
): readonly DecisionIssue[] =>
  issues
    .filter((issue) => !explained(issue) && !handled.includes(issue.number))
    .toSorted((a, b) => a.number - b.number);

export const nextOf = (
  issues: readonly DecisionIssue[],
  selection: Selection,
  handled: readonly number[],
): DecisionIssue | undefined => {
  switch (selection.kind) {
    case "all":
      return unexplainedOf(issues, handled)[0];
    case "issue":
      return handled.includes(selection.number)
        ? undefined
        : issues.find((issue) => issue.number === selection.number);
    case "limit": {
      const left = handled.length < selection.count ? unexplainedOf(issues, handled) : [];
      return selection.from === "old" ? left[0] : left.at(-1);
    }
  }
};

export const takenOf = (issues: readonly DecisionIssue[], selection: Selection): number => {
  switch (selection.kind) {
    case "all":
      return unexplainedOf(issues, []).length;
    case "issue":
      return issues.some((issue) => issue.number === selection.number) ? 1 : 0;
    case "limit":
      return Math.min(selection.count, unexplainedOf(issues, []).length);
  }
};

const MEASURE = `onload = () => {
  const page = document.querySelector("iframe").contentDocument;
  document.title = String(Math.max(page.documentElement.scrollHeight, page.body === null ? 0 : page.body.scrollHeight));
};`;

const attribute = (text: string): string => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

export const framedPage = (html: string, height: number): string =>
  `<!DOCTYPE html><title></title><style>body{margin:0}iframe{border:0;display:block}</style><script>${MEASURE}</script><iframe sandbox="allow-same-origin" width="${PAGE_WIDTH}" height="${height}" srcdoc="${attribute(html)}"></iframe>`;

export const pageUrl = (html: string): string =>
  `data:text/html;charset=utf-8;base64,${Buffer.from(html).toString("base64")}`;

export const heightOf = (dom: string): number | null => {
  const height = Number(/<title>(\d+)<\/title>/u.exec(dom)?.[1] ?? 0);
  return height > 0 && height <= MAX_HEIGHT ? height : null;
};

export const isWholeDom = (dom: string): boolean =>
  /<title>[^<]+<\/title>/u.test(dom) && dom.trimEnd().endsWith("</html>");

const PNG_HEAD = "89504e470d0a1a0a0000000d49484452";
const PNG_END = "0000000049454e44ae426082";

const hexOf = (side: number): string => (side * SCALE).toString(16).padStart(8, "0");

export const isWholeImage = (pngHex: string, height: number): boolean =>
  pngHex.startsWith(`${PNG_HEAD}${hexOf(PAGE_WIDTH)}${hexOf(height)}`) && pngHex.endsWith(PNG_END);
