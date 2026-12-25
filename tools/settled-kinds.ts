export type Kind = "manifest";

const MANIFEST = /^plugins\/[^/]+\/\.claude-plugin\/plugin\.json$/u;

export const kindOf = (path: string): Kind | null => (MANIFEST.test(path) ? "manifest" : null);
