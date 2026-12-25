import type { SkillEntry } from "./drive-settings.ts";

export const entriesOn = (
  labels: readonly string[],
  entries: readonly SkillEntry[],
): readonly SkillEntry[] => {
  const carried = new Set(labels.map((label) => label.toLowerCase()));
  return entries.filter(({ label }) => carried.has(label.toLowerCase()));
};

export const needsLabel = (labels: readonly string[], entries: readonly SkillEntry[]): boolean =>
  entries.length > 1 && entriesOn(labels, entries).length === 0;
