import { createHash } from "node:crypto";
import { fencedLines } from "./fences.ts";
import { splitLines, squeeze } from "./text.ts";

export type PostedTouch =
  | { readonly path: string; readonly kind: "append" }
  | { readonly path: string; readonly kind: "section"; readonly section: string }
  | { readonly path: string; readonly kind: "wide" };

export type UnplacedTouch = { readonly path: string; readonly kind: "unknown" };

export const FILES_HEADING = "## Files";

export const FILE_SHAPE = "- `<path>`: append|section <name>|wide";

export type FileList = {
  readonly files: readonly PostedTouch[];
  readonly malformed: readonly string[];
};

export type Fingerprinted = {
  readonly title: string;
  readonly body: string | null;
};

const FILE = /^- `([^`]+)`: (append|wide|section (.+))$/u;

const FINGERPRINT_VERSION = 3;

const withoutCr = (text: string | null): string => (text ?? "").replaceAll("\r", "");

export const fingerprintOf = (issue: Fingerprinted): string =>
  createHash("sha256")
    .update(JSON.stringify([FINGERPRINT_VERSION, issue.title, withoutCr(issue.body)]))
    .digest("hex");

export const touchOf = (line: string): PostedTouch | null => {
  const found = FILE.exec(line.trimEnd());
  if (found === null) {
    return null;
  }
  const [, path = "", scope, section] = found;
  if (section !== undefined) {
    return { path, kind: "section", section };
  }
  return { path, kind: scope === "append" ? "append" : "wide" };
};

export const issueTextLine = (fingerprint: string): string => `Issue text: ${fingerprint}`;

const linesOf = (text: string): readonly string[] =>
  splitLines(text).map((line) => line.replace(/\r+$/u, ""));

export const sectionOf = (text: string, heading: string): readonly string[] | null => {
  const all = linesOf(text);
  const fenced = fencedLines(all);
  const lines = all.filter((_, i) => !fenced.has(i + 1));
  const start = lines.lastIndexOf(heading);
  if (start === -1) {
    return null;
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("# ") || line.startsWith("## "));
  return (end === -1 ? rest : rest.slice(0, end)).filter((line) => line.trim() !== "");
};

export const readFileList = (text: string): FileList => {
  const body = sectionOf(text, FILES_HEADING) ?? [];
  if (body.length === 0) {
    return { files: [], malformed: [FILES_HEADING] };
  }
  return {
    files: body.map(touchOf).filter((touch) => touch !== null),
    malformed: body.filter((line) => touchOf(line) === null),
  };
};

const covers = (dir: string, path: string): boolean => dir.endsWith("/") && path.startsWith(dir);

export const touchesConflict = (
  x: PostedTouch | UnplacedTouch,
  y: PostedTouch | UnplacedTouch,
): boolean =>
  (x.path === y.path || covers(x.path, y.path) || covers(y.path, x.path)) &&
  (x.kind === "wide" ||
    y.kind === "wide" ||
    (x.kind === "section" && y.kind === "section" && squeeze(x.section) === squeeze(y.section)));
