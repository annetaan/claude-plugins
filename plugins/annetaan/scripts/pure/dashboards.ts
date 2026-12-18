export type DashboardComment = {
  readonly id: number;
  readonly login: string;
  readonly body: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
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
