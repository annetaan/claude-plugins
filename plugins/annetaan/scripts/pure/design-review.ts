import { DESIGN_COMMENT } from "./comment-markers.ts";
import { issueTextLine, sectionOf } from "./deps-record.ts";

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

export const designComment = (design: string, fingerprint: string): string => {
  const body = design.replace(/\s+$/u, "");
  const section = readDesignReview(body).section ? "" : `\n\n${DESIGN_REVIEW_HEADING}\n\n${NONE}`;
  return `${DESIGN_COMMENT}\n\n${issueTextLine(fingerprint)}\n\n${body}${section}\n`;
};

export const readDesignReview = (text: string): DesignReviewRead => {
  const body = sectionOf(text, DESIGN_REVIEW_HEADING);
  if (body === null) {
    return { section: false };
  }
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
