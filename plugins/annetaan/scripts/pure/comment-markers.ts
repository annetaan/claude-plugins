export const MARKERS: readonly string[] = ["**[pj-auto]**", "**[cleanup]**"];

export const HANDOVER = "**[pj-auto]** Handover notes";

export const markerProblem = (path: string, text: string): string | null =>
  MARKERS.some((marker) => text.startsWith(marker)) ? null : `${path} does not start with a marker`;
