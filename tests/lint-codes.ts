import assert from "node:assert/strict";

export type Reason = { readonly code: string; readonly fix: string };

export const codesOf = (reasons: unknown): readonly string[] => {
  assert.ok(Array.isArray(reasons), `reasons is no list: ${JSON.stringify(reasons)}`);
  return reasons.map((reason: unknown) => {
    assert.ok(
      typeof reason === "object" &&
        reason !== null &&
        "code" in reason &&
        "fix" in reason &&
        typeof reason.code === "string" &&
        typeof reason.fix === "string",
      `a reason carries no code and fix: ${JSON.stringify(reason)}`,
    );
    assert.match(reason.fix, /`[^`]+`/u, `the reason ${reason.code} names no shape to write`);
    return reason.code;
  });
};
