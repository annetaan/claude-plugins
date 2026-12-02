export const MIN_SAMPLE_RUNS = 10;

export const sampleNote = (count: number, unit: "run" | "wait"): string | null =>
  count <= MIN_SAMPLE_RUNS
    ? `only ${count} ${unit}${count === 1 ? "" : "s"}; ten ${unit}s is not enough to compare two designs`
    : null;

export const median = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
};
