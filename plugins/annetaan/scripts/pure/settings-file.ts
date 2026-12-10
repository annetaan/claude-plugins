import { splitLines } from "./text.ts";

export const SETTINGS_PATH = ".claude/annetaan-settings.md";

export type FrontMatterEntry = {
  readonly key: string;
  readonly value: string;
  readonly lines: readonly string[];
};

const entryOf = (line: string): FrontMatterEntry => {
  const at = line.indexOf(":");
  return at === -1
    ? { key: line.trim(), value: "", lines: [line] }
    : { key: line.slice(0, at).trim(), value: line.slice(at + 1).trim(), lines: [line] };
};

export const frontMatter = (text: string): readonly FrontMatterEntry[] | null => {
  const lines = splitLines(text);
  const close = lines.indexOf("---", 1);
  if (lines[0] !== "---" || close === -1) {
    return null;
  }
  return lines.slice(1, close).reduce<readonly FrontMatterEntry[]>((entries, line) => {
    if (line.trim() === "") {
      return entries;
    }
    if (!/^\s/u.test(line)) {
      return [...entries, entryOf(line)];
    }
    const last = entries.at(-1);
    return last === undefined
      ? entries
      : [...entries.slice(0, -1), { ...last, lines: [...last.lines, line] }];
  }, []);
};

export const mergeResolver = (text: string | null): string | null => {
  const entry = (text === null ? null : frontMatter(text))?.findLast(
    (one) => one.key === "merge-resolver",
  );
  return entry === undefined || entry.value === "" ? null : entry.value;
};
