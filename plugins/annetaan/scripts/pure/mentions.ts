import { escapeRegExp, squeeze } from "./text.ts";

export type Hit = {
  readonly phrase: string;
  readonly path: string;
  readonly line: number;
  readonly text: string;
};

const phrasePattern = (phrase: string): RegExp =>
  new RegExp(squeeze(phrase).split(" ").map(escapeRegExp).join("\\s+"), "gu");

const lineAt = (text: string, index: number): number => text.slice(0, index).split("\n").length;

export const phraseHits = (
  phrase: string,
  files: readonly (readonly [string, string])[],
): readonly Hit[] =>
  squeeze(phrase) === ""
    ? []
    : files.flatMap(([path, text]) => {
        const lines = text.split("\n");
        return [...text.matchAll(phrasePattern(phrase))].map((match) => {
          const first = lineAt(text, match.index);
          const last = lineAt(text, match.index + match[0].length);
          return {
            phrase,
            path,
            line: first,
            text: squeeze(lines.slice(first - 1, last).join(" ")),
          };
        });
      });

export type Removed = {
  readonly path: string;
  readonly text: string;
  readonly fenced: boolean;
};

export type DiffLines = {
  readonly removed: readonly Removed[];
  readonly added: readonly string[];
};

export type Mention = {
  readonly name: string;
  readonly path: string;
  readonly line: number;
  readonly text: string;
};

const HEADING = /^#{1,6}\s+(.*?)\s*#*\s*$/u;
const SPAN = /(`+)([^`\n]+?)\1/gu;
const FENCE = /^ {0,3}(`{3,}|~{3,})/u;
const OLD_START = /^@@ -(\d+)/u;
const SHORTEST = 3;

export const fencedLines = (lines: readonly string[]): ReadonlySet<number> => {
  const fenced = new Set<number>();
  let open = "";
  lines.forEach((line, i) => {
    const marker = FENCE.exec(line)?.[1] ?? "";
    if (open !== "") {
      fenced.add(i + 1);
      if (marker.startsWith(open) && line.trim() === marker) {
        open = "";
      }
    } else if (marker !== "") {
      fenced.add(i + 1);
      open = marker;
    }
  });
  return fenced;
};

export const headingsOf = (text: string): readonly string[] => {
  const lines = text.split("\n");
  const fenced = fencedLines(lines);
  return lines.flatMap((line, i) => {
    const match = fenced.has(i + 1) ? null : HEADING.exec(line);
    return match === null ? [] : [squeeze(match[1] ?? "")];
  });
};

export const diffLines = (diff: string, before: (path: string) => string): DiffLines => {
  const removed: Removed[] = [];
  const added: string[] = [];
  const fences = new Map<string, ReadonlySet<number>>();
  const fencedIn = (path: string): ReadonlySet<number> => {
    const known = fences.get(path) ?? fencedLines(before(path).split("\n"));
    fences.set(path, known);
    return known;
  };
  let path = "";
  let oldLine = 0;
  let inHunk = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      inHunk = false;
    } else if (!inHunk && line.startsWith("--- ")) {
      path = line.startsWith("--- a/") ? line.slice("--- a/".length) : "";
    } else if (line.startsWith("@@")) {
      inHunk = true;
      oldLine = Number(OLD_START.exec(line)?.[1] ?? "0");
    } else if (inHunk && line.startsWith("-")) {
      removed.push({ path, text: line.slice(1), fenced: fencedIn(path).has(oldLine) });
      oldLine += 1;
    } else if (inHunk && line.startsWith("+")) {
      added.push(line.slice(1));
    }
  }
  return { removed, added };
};

export const retiredNames = (
  diff: DiffLines,
  headingsNow: ReadonlySet<string>,
  inCode: (name: string) => boolean,
): readonly string[] => {
  const added = squeeze(diff.added.join(" "));
  const names = diff.removed.flatMap(({ path, text: line, fenced }): readonly string[] => {
    if (!path.endsWith(".md")) {
      return [];
    }
    const heading = fenced ? null : HEADING.exec(line);
    if (heading !== null) {
      const text = squeeze(heading[1] ?? "");
      return text === "" || headingsNow.has(text) ? [] : [text];
    }
    return [...line.matchAll(SPAN)]
      .map((match) => squeeze(match[2] ?? ""))
      .filter((name) => name.length >= SHORTEST && !added.includes(name) && !inCode(name));
  });
  return [...new Set(names)];
};
