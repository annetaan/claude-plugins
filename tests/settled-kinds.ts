export type Kind = "manifest" | "ceilings";

export const CEILINGS = "tests/role-ceilings.json";
const MANIFEST = /^plugins\/[^/]+\/\.claude-plugin\/plugin\.json$/u;

export const kindOf = (path: string): Kind | null =>
  path === CEILINGS ? "ceilings" : MANIFEST.test(path) ? "manifest" : null;
