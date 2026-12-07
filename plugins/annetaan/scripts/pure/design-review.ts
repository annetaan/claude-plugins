import { DESIGN_COMMENT } from "./comment-markers.ts";
import { fencedLines } from "./mentions.ts";
import { splitLines } from "./text.ts";

export const DESIGN_REVIEW_HEADING = "## Design review";

export const ANSWER_SHAPE =
  "- DR<k> taken|rejected (<path>, <path>): <title> — <reason>, or None. alone";

export type DesignReviewAnswer = {
  readonly finding: number;
  readonly verdict: "taken" | "rejected";
  readonly paths: readonly string[];
};

export type DesignReviewRead =
  | { readonly section: false }
  | {
      readonly section: true;
      readonly answers: readonly DesignReviewAnswer[];
      readonly malformed: readonly string[];
    };

const ANSWER = /^- DR([1-9][0-9]*) (taken|rejected) \(([^()]+)\): (\S.*)$/u;

const PATH = /^[^\s`]+$/u;

const NONE = "None.";

const parseAnswer = (line: string): DesignReviewAnswer | null => {
  const found = ANSWER.exec(line);
  if (found === null) {
    return null;
  }
  const [, finding = "", verdict, list = ""] = found;
  const paths = list.split(", ");
  if (!paths.every((path) => PATH.test(path))) {
    return null;
  }
  return { finding: Number(finding), verdict: verdict === "taken" ? "taken" : "rejected", paths };
};

export const designComment = (design: string): string => {
  const body = design.replace(/\s+$/u, "");
  const section = readDesignReview(body).section ? "" : `\n\n${DESIGN_REVIEW_HEADING}\n\n${NONE}`;
  return `${DESIGN_COMMENT}\n\n${body}${section}\n`;
};

export const readDesignReview = (text: string): DesignReviewRead => {
  const all = splitLines(text).map((line) => line.replace(/\r+$/u, ""));
  const fenced = fencedLines(all);
  const lines = all.filter((_, i) => !fenced.has(i + 1));
  const start = lines.lastIndexOf(DESIGN_REVIEW_HEADING);
  if (start === -1) {
    return { section: false };
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("# ") || line.startsWith("## "));
  const body = (end === -1 ? rest : rest.slice(0, end)).filter((line) => line.trim() !== "");
  if (body.length === 0) {
    return { section: true, answers: [], malformed: [DESIGN_REVIEW_HEADING] };
  }
  if (body.length === 1 && body[0] === NONE) {
    return { section: true, answers: [], malformed: [] };
  }
  const answers: DesignReviewAnswer[] = [];
  const malformed: string[] = [];
  for (const line of body) {
    const answer = parseAnswer(line);
    if (answer === null || answers.some((one) => one.finding === answer.finding)) {
      malformed.push(line);
    } else {
      answers.push(answer);
    }
  }
  return { section: true, answers, malformed };
};
