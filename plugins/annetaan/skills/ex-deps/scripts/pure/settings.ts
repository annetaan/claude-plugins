import { splitLines } from "../../../../scripts/pure/text.ts";

export const SETTINGS_PATH = ".claude/annetaan-ex.md";

export type Settings =
  | { readonly excludeLabels: readonly string[] }
  | { readonly problems: readonly string[] };

const KEY = "exclude-labels";

const QUOTED = /^"([^"\\]*)"$|^'([^']*)'$/u;

const PLAIN = /^[^\s,[\]{}"'#][^,[\]{}"']*$/u;

const listItems = (value: string): readonly string[] | null => {
  if (!value.startsWith("[") || !value.endsWith("]")) {
    return null;
  }
  const inner = value.slice(1, -1).trim();
  if (inner === "") {
    return [];
  }
  const items: string[] = [];
  for (const raw of inner.split(",")) {
    const item = raw.trim();
    const quoted = QUOTED.exec(item);
    if (quoted !== null) {
      items.push(quoted[1] ?? quoted[2] ?? "");
    } else if (PLAIN.test(item)) {
      items.push(item);
    } else {
      return null;
    }
  }
  return items;
};

export const parseSettings = (text: string | null): Settings => {
  if (text === null) {
    return { excludeLabels: [] };
  }
  const lines = splitLines(text);
  const close = lines.indexOf("---", 1);
  if (lines[0] !== "---" || close === -1) {
    return { problems: [`${SETTINGS_PATH} has no front matter between two --- lines`] };
  }
  const problems: string[] = [];
  let excludeLabels: readonly string[] = [];
  const seen = new Set<string>();
  for (const line of lines.slice(1, close)) {
    if (line.trim() === "") {
      continue;
    }
    const at = line.indexOf(":");
    const key = at === -1 ? line.trim() : line.slice(0, at).trim();
    if (key !== KEY || /^\s/u.test(line)) {
      problems.push(`${SETTINGS_PATH}: unknown key ${key}`);
      continue;
    }
    if (seen.has(key)) {
      problems.push(`${SETTINGS_PATH}: ${key} is given twice`);
      continue;
    }
    seen.add(key);
    const items = listItems(line.slice(at + 1).trim());
    if (items === null || items.some((item) => item === "")) {
      problems.push(
        `${SETTINGS_PATH}: ${key} is not a list of label names, such as [wontfix, idea]`,
      );
    } else {
      excludeLabels = items;
    }
  }
  return problems.length > 0 ? { problems } : { excludeLabels };
};
