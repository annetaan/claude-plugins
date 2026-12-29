export const MARK_LABEL = "auto";

export const HOLD_LABELS: readonly string[] = ["ask", "decision"];

export const DRIVE_DASHBOARD_LABEL = "drive-dashboard";

export const DEPS_DASHBOARD_LABEL = "deps-dashboard";

export const QUEUE_DASHBOARD_LABEL = "queue-dashboard";

export const DASHBOARD_LABELS: readonly string[] = [
  DRIVE_DASHBOARD_LABEL,
  DEPS_DASHBOARD_LABEL,
  QUEUE_DASHBOARD_LABEL,
];

export type Parent = { readonly repository: string; readonly labels: readonly string[] };

const holdsMark = (labels: readonly string[]): boolean =>
  labels.some((label) => label.toLowerCase() === MARK_LABEL);

export const isMarked = (
  { labels, parent }: { readonly labels: readonly string[]; readonly parent: Parent | null },
  repository: string,
): boolean =>
  holdsMark(labels) ||
  (labels.includes("planned") &&
    parent !== null &&
    parent.repository === repository &&
    holdsMark(parent.labels));

const WRITERS: readonly string[] = ["WRITE", "MAINTAIN", "ADMIN"];

export const canWrite = (permission: string): boolean => WRITERS.includes(permission);

export type Place = {
  readonly dashboard: boolean;
  readonly hold: boolean;
  readonly inSet: boolean;
};

export const placeOf = (
  {
    labels,
    marked,
    authorWrites,
  }: {
    readonly labels: readonly string[];
    readonly marked: boolean;
    readonly authorWrites: boolean;
  },
  excludeLabels: readonly string[],
): Place => {
  const dashboard = labels.some((label) => DASHBOARD_LABELS.includes(label));
  const hold =
    !dashboard &&
    labels.some((label) => HOLD_LABELS.includes(label) || excludeLabels.includes(label));
  return { dashboard, hold, inSet: marked && authorWrites && !hold && !dashboard };
};
