import { DRIVE_MARKER } from "../../../../scripts/pure/drive-comments.ts";
import type { SkillEntry } from "../../../../scripts/pure/drive-settings.ts";
import { entriesOn } from "../../../../scripts/pure/skill-labels.ts";

export type SkillPick =
  | {
      readonly kind: "skill";
      readonly skill: string;
      readonly args: string;
      readonly label: string;
    }
  | { readonly kind: "ambiguous"; readonly labels: readonly string[] }
  | { readonly kind: "unlabelled" };

export const resolveSkill = (
  issueLabels: readonly string[],
  entries: readonly SkillEntry[],
): SkillPick => {
  const carried = entriesOn(issueLabels, entries);
  if (carried.length > 1) {
    return { kind: "ambiguous", labels: carried.map(({ label }) => label) };
  }
  const [entry] = carried.length === 0 && entries.length === 1 ? entries : carried;
  if (entry !== undefined) {
    return { kind: "skill", skill: entry.skill, args: entry.args, label: entry.label };
  }
  return { kind: "unlabelled" };
};

const AND = new Intl.ListFormat("en");

export const renderAmbiguousComment = (labels: readonly string[]): string =>
  [
    `${DRIVE_MARKER} Labels: this issue carries ${AND.format(labels.map((label) => `\`${label}\``))}. Only one label may pick the skill that runs it, so no drive starts it.`,
    "Keep one of them, remove the others, then remove the `ask` label, and a drive picks the issue up again.",
  ].join("\n\n");
