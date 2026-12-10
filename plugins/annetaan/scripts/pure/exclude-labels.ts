import { frontMatter, SETTINGS_PATH } from "./settings-file.ts";

export type ExcludeLabels =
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

export const parseExcludeLabels = (text: string | null): ExcludeLabels => {
  if (text === null) {
    return { excludeLabels: [] };
  }
  const entries = frontMatter(text);
  if (entries === null) {
    return { problems: [`${SETTINGS_PATH} has no front matter between two --- lines`] };
  }
  const given = entries.filter((entry) => entry.key === KEY);
  const [entry, ...again] = given;
  if (entry === undefined) {
    return { excludeLabels: [] };
  }
  if (again.length > 0) {
    return { problems: [`${SETTINGS_PATH}: ${KEY} is given twice`] };
  }
  const items = entry.lines.length === 1 ? listItems(entry.value) : null;
  if (items === null || items.some((item) => item === "")) {
    return {
      problems: [`${SETTINGS_PATH}: ${KEY} is not a list of label names, such as [wontfix, idea]`],
    };
  }
  return { excludeLabels: items };
};
