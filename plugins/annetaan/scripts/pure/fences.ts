const FENCE = /^ {0,3}(`{3,}|~{3,})/u;

export const fencedLines = (lines: readonly string[]): ReadonlySet<number> => {
  const fenced = new Set<number>();
  let open = "";
  lines.forEach((line, i) => {
    const marker = FENCE.exec(line)?.[1] ?? "";
    if (open !== "") {
      fenced.add(i + 1);
      if (marker.startsWith(open) && line.trim() === marker) {
        open = "";
      }
    } else if (marker !== "") {
      fenced.add(i + 1);
      open = marker;
    }
  });
  return fenced;
};
