import { DESIGN_COMMENT } from "./comment-markers.ts";
import { issueTextLine } from "./file-list.ts";

export const designComment = (design: string, fingerprint: string): string =>
  `${DESIGN_COMMENT}\n\n${issueTextLine(fingerprint)}\n\n${design.replace(/\s+$/u, "")}\n`;
