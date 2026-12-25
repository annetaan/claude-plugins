import { run } from "./command.ts";
import { LABELS, type LabelName } from "./pure/github-issue.ts";

export const ensureLabel = (name: LabelName, cwd?: string): string | null => {
  const [color, description] = LABELS[name];
  const result = run(
    ["gh", "label", "create", name, "--color", color, "--description", description],
    cwd === undefined ? {} : { cwd },
  );
  return result.code === 0 || result.stderr.includes("already exists")
    ? null
    : result.stderr.trim();
};
