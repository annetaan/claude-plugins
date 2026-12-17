import { nulSplit } from "./include-rules.ts";

export type FileAt = { readonly mode: string; readonly blob: string } | null;

type Tracked = {
  readonly kind: "tracked";
  readonly base: FileAt;
  readonly index: FileAt;
  readonly workingMode: string | null;
  readonly workingIsIndex: boolean;
};

export type StatusEntry = { readonly path: string; readonly line: string } & (
  | Tracked
  | { readonly kind: "untracked" }
  | { readonly kind: "other" }
);

const ABSENT = "000000";
const REGULAR: ReadonlySet<string> = new Set(["100644", "100755"]);

const fileAt = (mode: string, blob: string): FileAt => (mode === ABSENT ? null : { mode, blob });

export const treeFiles = (out: string): ReadonlyMap<string, FileAt> =>
  new Map(
    nulSplit(out).map((line) => {
      const tab = line.indexOf("\t");
      const [mode = ABSENT, , blob = ""] = line.slice(0, tab).split(" ");
      return [line.slice(tab + 1), fileAt(mode, blob)];
    }),
  );

const UNTRACKED = "? ";
const FIELDS_BEFORE_PATH = { ordinary: 8, unmerged: 10 };

const statusEntry = (record: string): StatusEntry => {
  if (record.startsWith(UNTRACKED)) {
    const path = record.slice(UNTRACKED.length);
    return { kind: "untracked", path, line: `?? ${path}` };
  }
  const fields = record.split(" ");
  const [type, letters = "", sub = "", headMode = "", indexMode = "", workingMode = ""] = fields;
  const [headBlob = "", indexBlob = ""] = fields.slice(6);
  const path = fields
    .slice(type === "u" ? FIELDS_BEFORE_PATH.unmerged : FIELDS_BEFORE_PATH.ordinary)
    .join(" ");
  const shown = { path, line: `${letters.replaceAll(".", " ")} ${path}` };
  return type === "u" || sub.startsWith("S")
    ? { kind: "other", ...shown }
    : {
        kind: "tracked",
        ...shown,
        base: fileAt(headMode, headBlob),
        index: fileAt(indexMode, indexBlob),
        workingMode: workingMode === ABSENT ? null : workingMode,
        workingIsIndex: letters.endsWith("."),
      };
};

export const statusEntries = (out: string): readonly StatusEntry[] =>
  nulSplit(out).map((record) => statusEntry(record));

export const sameFile = (a: FileAt, b: FileAt): boolean =>
  a?.mode === b?.mode && a?.blob === b?.blob;

export const heldBy = (base: FileAt, ours: FileAt, version: FileAt): "held" | "lost" | "merge" => {
  if (sameFile(version, ours) || sameFile(version, base)) {
    return "held";
  }
  if (base === null || ours === null || version === null) {
    return "lost";
  }
  if (![base, ours, version].every((file) => REGULAR.has(file.mode))) {
    return "lost";
  }
  if (version.mode !== base.mode && version.mode !== ours.mode) {
    return "lost";
  }
  return version.blob === base.blob || version.blob === ours.blob ? "held" : "merge";
};
