export type Verdict =
  | { readonly kind: "ok" }
  | { readonly kind: "broken"; readonly seed: string | null }
  | { readonly kind: "unreached"; readonly observations: readonly string[] }
  | { readonly kind: "unchecked"; readonly missing: readonly ("invariant" | "observation")[] };

const countOf = (source: string, qualifier: string): number =>
  source.match(new RegExp(`^\\s*${qualifier}\\s+[A-Za-z_][A-Za-z0-9_]*\\b`, "gmu"))?.length ?? 0;

export const declaredOf = (
  source: string,
): { readonly invariants: number; readonly observations: number } => ({
  invariants: countOf(source, "invariant"),
  observations: countOf(source, "observation"),
});

const SEED = /--seed=(0x[0-9a-f]+)/u;

const UNREACHED = /no trace reached (.+?) \(/u;

const ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "gu");

export const verdictOf = (source: string, coloured: string, code: number): Verdict => {
  const output = coloured.replace(ESCAPE, "");
  if (code !== 0) {
    return { kind: "broken", seed: SEED.exec(output)?.[1] ?? null };
  }
  const declared = declaredOf(source);
  const missing = [
    ...(declared.invariants === 0 ? (["invariant"] as const) : []),
    ...(declared.observations === 0 ? (["observation"] as const) : []),
  ];
  if (missing.length > 0) {
    return { kind: "unchecked", missing };
  }
  const unreached = UNREACHED.exec(output)?.[1];
  return unreached === undefined
    ? { kind: "ok" }
    : { kind: "unreached", observations: unreached.split(", ") };
};

export const replayLine = (model: string, seed: string): string =>
  `Replay: bash tools/model-check.sh --seed=${seed} ${model}`;
