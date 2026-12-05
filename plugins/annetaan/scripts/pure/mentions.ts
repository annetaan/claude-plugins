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

export type DiffLines = {
  readonly removed: readonly (readonly [string, string])[];
  readonly added: readonly string[];
};

const HEADING = /^#{1,6}\s+(.*?)\s*#*\s*$/u;
const SPAN = /(`+)([^`\n]+?)\1/gu;
const SHORTEST = 3;

export const headingsOf = (text: string): readonly string[] =>
  text.split("\n").flatMap((line) => {
    const match = HEADING.exec(line);
    return match === null ? [] : [squeeze(match[1] ?? "")];
  });

export const diffLines = (diff: string): DiffLines => {
  const removed: (readonly [string, string])[] = [];
  const added: string[] = [];
  let path = "";
  let inHunk = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      inHunk = false;
    } else if (!inHunk && line.startsWith("--- ")) {
      path = line.startsWith("--- a/") ? line.slice("--- a/".length) : "";
    } else if (line.startsWith("@@")) {
      inHunk = true;
    } else if (inHunk && line.startsWith("-")) {
      removed.push([path, line.slice(1)]);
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
  const names = diff.removed.flatMap(([path, line]): readonly string[] => {
    if (!path.endsWith(".md")) {
      return [];
    }
    const heading = HEADING.exec(line);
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
