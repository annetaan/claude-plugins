import { compareVersions, versionOf, type Version } from "./version.ts";

const VERSION = /gh version (\d+\.\d+\.\d+)/;

const MINIMUM: Version = [2, 99, 0];

export const requiredGh = (
  text: string,
):
  | { readonly kind: "ok"; readonly version: string }
  | { readonly kind: "old"; readonly message: string } => {
  const v = versionOf(VERSION.exec(text)?.[1] ?? "");
  if (v !== null && compareVersions(v, MINIMUM) >= 0) {
    return { kind: "ok", version: v.join(".") };
  }
  return {
    kind: "old",
    message: `gh ${MINIMUM.join(".")} or later is required, found ${v === null ? "an unknown version" : v.join(".")}`,
  };
};
