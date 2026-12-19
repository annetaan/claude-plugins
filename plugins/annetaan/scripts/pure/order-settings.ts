import { frontMatter, SETTINGS_PATH, type FrontMatterEntry } from "./settings-file.ts";

export type OrderSettings =
  | { readonly excludeLabels: readonly string[]; readonly settledFiles: readonly string[] }
  | { readonly problems: readonly string[] };

type ListKey = { readonly key: string; readonly holds: string };

const EXCLUDE_LABELS: ListKey = {
  key: "exclude-labels",
  holds: "label names, such as [wontfix, idea]",
};

const SETTLED_FILES: ListKey = {
  key: "merge-resolver-files",
  holds: "file paths, such as [package-lock.json, packages/*/version.json]",
};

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

type Listed = { readonly items: readonly string[]; readonly problems: readonly string[] };

const listOf = (entries: readonly FrontMatterEntry[], { key, holds }: ListKey): Listed => {
  const [entry, ...again] = entries.filter((each) => each.key === key);
  if (entry === undefined) {
    return { items: [], problems: [] };
  }
  if (again.length > 0) {
    return { items: [], problems: [`${SETTINGS_PATH}: ${key} is given twice`] };
  }
  const items = entry.lines.length === 1 ? listItems(entry.value) : null;
  return items === null || items.some((item) => item === "")
    ? { items: [], problems: [`${SETTINGS_PATH}: ${key} is not a list of ${holds}`] }
    : { items, problems: [] };
};

export const parseOrderSettings = (text: string | null): OrderSettings => {
  const entries = text === null ? [] : frontMatter(text);
  if (entries === null) {
    return { problems: [`${SETTINGS_PATH} has no front matter between two --- lines`] };
  }
  const labels = listOf(entries, EXCLUDE_LABELS);
  const files = listOf(entries, SETTLED_FILES);
  const problems = [...labels.problems, ...files.problems];
  return problems.length > 0
    ? { problems }
    : { excludeLabels: labels.items, settledFiles: files.items };
};
