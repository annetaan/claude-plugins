import { field } from "./pr-checks.ts";

const OFF_BY = [
  "DISABLE_UPDATES",
  "DISABLE_AUTOUPDATER",
  "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
] as const;

const FORCED_BY = "FORCE_AUTOUPDATE_PLUGINS";

export type JsonFile =
  | { readonly kind: "read"; readonly value: unknown }
  | { readonly kind: "missing" }
  | { readonly kind: "unreadable" };

const isOn = (text: string | undefined): boolean =>
  text !== undefined && ["1", "true", "yes", "on"].includes(text.toLowerCase());

const flagIn = (file: JsonFile, path: readonly string[]): boolean | null => {
  if (file.kind !== "read") {
    return file.kind === "unreadable" ? false : null;
  }
  const flag = path.reduce(field, file.value);
  return typeof flag === "boolean" ? flag : null;
};

export const autoUpdateOf = (
  marketplace: string,
  settings: readonly JsonFile[],
  known: JsonFile,
  env: Readonly<Record<string, string | undefined>>,
): boolean => {
  if (OFF_BY.some((name) => isOn(env[name])) && !isOn(env[FORCED_BY])) {
    return false;
  }
  const flags = [
    ...settings.map((file) => flagIn(file, ["extraKnownMarketplaces", marketplace, "autoUpdate"])),
    flagIn(known, [marketplace, "autoUpdate"]),
  ];
  return flags.find((flag) => flag !== null) ?? false;
};
