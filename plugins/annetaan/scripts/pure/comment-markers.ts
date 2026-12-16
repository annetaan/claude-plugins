export const EXPLANATION = "**[explain-decisions]**";

export const DRIVE_MARKER = "**[ex-drive]**";

export const MARKERS: readonly string[] = [
  "**[pj-auto]**",
  "**[cleanup]**",
  "**[workflow]**",
  "**[ex-deps]**",
  EXPLANATION,
  DRIVE_MARKER,
];

export const DRIVE_LOCK_PREFIX = `${DRIVE_MARKER} lock: `;

export const DRIVE_HEARTBEAT_PREFIX = `${DRIVE_MARKER} Machine: `;

export const HANDOVER = "**[pj-auto]** Handover notes";

export const DECISION_WAITS = "**[pj-auto]** Decision waits";

export const DESIGN_COMMENT = "**[workflow]** Design";

export const DEPS_RECORD = "**[ex-deps]** Dependencies";

export const markerProblem = (path: string, text: string): string | null =>
  MARKERS.some((marker) => text.startsWith(marker)) ? null : `${path} does not start with a marker`;
