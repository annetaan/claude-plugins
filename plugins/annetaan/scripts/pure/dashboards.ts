export type DashboardComment = {
  readonly id: number;
  readonly login: string;
  readonly body: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
};

export const BODY_LIMIT = 60_000;

const moreLine = (leftOut: number): string => `- and ${leftOut} more`;

export const linesWithin = (lines: readonly string[], room: number): readonly string[] => {
  if (lines.join("\n").length <= room) {
    return lines;
  }
  let left = room - moreLine(lines.length).length;
  const shown = lines.findIndex((line) => {
    left -= line.length + 1;
    return left < 0;
  });
  return [...lines.slice(0, shown), moreLine(lines.length - shown)];
};

export type KeptDashboard = { readonly keep: number; readonly close: readonly number[] };

export type DashboardResolution =
  | KeptDashboard
  | { readonly action: "reopen"; readonly number: number }
  | { readonly action: "create" };

export const lowestKept = (one: number, others: readonly number[]): KeptDashboard => {
  const keep = Math.min(one, ...others);
  const rest = new Set([one, ...others].filter((n) => n !== keep));
  return { keep, close: [...rest].toSorted((a, b) => a - b) };
};

export const resolveDashboard = (
  openNumbers: readonly number[],
  closedNumbers: readonly number[],
): DashboardResolution => {
  const [first, ...others] = openNumbers;
  if (first !== undefined) {
    return lowestKept(first, others);
  }
  return closedNumbers.length > 0
    ? { action: "reopen", number: Math.min(...closedNumbers) }
    : { action: "create" };
};
