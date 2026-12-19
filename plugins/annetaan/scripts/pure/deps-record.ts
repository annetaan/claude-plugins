import { createHash } from "node:crypto";
import { DEPS_RECORD } from "./comment-markers.ts";
import { splitLines, squeeze } from "./text.ts";

export type Need = { readonly number: number; readonly why: string };

export type FileTouch =
  | { readonly path: string; readonly kind: "append" }
  | { readonly path: string; readonly kind: "section"; readonly section: string }
  | { readonly path: string; readonly kind: "wide" };

export type DepsRecord = {
  readonly fingerprint: string;
  readonly files: readonly FileTouch[];
  readonly needs: readonly Need[];
  readonly owned: readonly number[];
  readonly keptOff: readonly number[];
};

export type Fingerprinted = {
  readonly title: string;
  readonly body: string | null;
  readonly subIssues: readonly {
    readonly number: number;
    readonly title: string;
    readonly body: string | null;
  }[];
};

const HEADINGS = [
  "Files it changes:",
  "Needs first:",
  "Blocked by ex-deps:",
  "Kept off by a person:",
] as const;

const HEX = /^[0-9a-f]{64}$/u;

const FILE = /^- `([^`]+)`(?:: (append|wide|section (.+)))?$/u;

const FINGERPRINT_VERSION = 2;

const NEED = /^- #([1-9][0-9]*):(?: (.+))?$/u;

const NUMBER = /^- #([1-9][0-9]*)$/u;

const withoutCr = (text: string | null): string => (text ?? "").replaceAll("\r", "");

export const fingerprintOf = (issue: Fingerprinted): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        FINGERPRINT_VERSION,
        issue.title,
        withoutCr(issue.body),
        issue.subIssues
          .toSorted((a, b) => a.number - b.number)
          .map((sub) => [`#${sub.number}`, sub.title, withoutCr(sub.body)]),
      ]),
    )
    .digest("hex");

const listed = (lines: readonly string[]): readonly string[] =>
  lines.length === 0 ? ["- none"] : lines;

const scopeOf = (touch: FileTouch): string =>
  touch.kind === "section" ? `section ${squeeze(touch.section)}` : touch.kind;

export const renderRecord = (record: DepsRecord): string =>
  [
    DEPS_RECORD,
    "",
    `Judged: ${record.fingerprint}`,
    "",
    HEADINGS[0],
    ...listed(record.files.map((touch) => `- \`${touch.path}\`: ${scopeOf(touch)}`)),
    "",
    HEADINGS[1],
    ...listed(record.needs.map((need) => `- #${need.number}: ${squeeze(need.why)}`)),
    "",
    HEADINGS[2],
    ...listed(record.owned.map((n) => `- #${n}`)),
    "",
    HEADINGS[3],
    ...listed(record.keptOff.map((n) => `- #${n}`)),
    "",
  ].join("\n");

const PATTERNS = { file: FILE, need: NEED, number: NUMBER } as const;

const captures = (
  lines: readonly string[],
  kind: keyof typeof PATTERNS,
): readonly (readonly string[])[] | null => {
  if (lines.length === 1 && lines[0] === "- none") {
    return [];
  }
  const out = lines.map((line) => PATTERNS[kind].exec(line)?.slice(1) ?? null);
  return out.length === 0 || out.includes(null)
    ? null
    : out.flatMap((m: readonly string[] | null) => (m === null ? [] : [m]));
};

const touchOf = ([path = "", scope, section]: readonly string[]): FileTouch =>
  section === undefined
    ? { path, kind: scope === "append" ? "append" : "wide" }
    : { path, kind: "section", section };

const blocksOf = (lines: readonly string[]): readonly (readonly string[])[] =>
  lines
    .join("\n")
    .split(/\n{2,}/u)
    .map((block: string) => block.split("\n").filter((line) => line !== ""))
    .filter((block: readonly string[]) => block.length > 0);

export const parseRecord = (body: string | null): DepsRecord | null => {
  const blocks = blocksOf(splitLines(withoutCr(body)).map((line) => line.trimEnd()));
  const [head, judged, ...rest] = blocks;
  const fingerprint = judged?.[0]?.startsWith("Judged: ") ? judged[0].slice(8) : "";
  if (
    blocks.length !== 6 ||
    head?.join("\n") !== DEPS_RECORD ||
    judged?.length !== 1 ||
    !HEX.test(fingerprint) ||
    rest.some((block, i) => block[0] !== HEADINGS[i])
  ) {
    return null;
  }
  const [files, needs, owned, keptOff] = rest.map((block) => block.slice(1));
  const parsed = [
    captures(files ?? [], "file"),
    captures(needs ?? [], "need"),
    captures(owned ?? [], "number"),
    captures(keptOff ?? [], "number"),
  ];
  const [f, n, o, k] = parsed;
  if (f === null || n === null || o === null || k === null || f === undefined) {
    return null;
  }
  return {
    fingerprint,
    files: f.map(touchOf),
    needs: (n ?? []).map((m) => ({ number: Number(m[0]), why: m[1] ?? "" })),
    owned: (o ?? []).map((m) => Number(m[0])),
    keptOff: (k ?? []).map((m) => Number(m[0])),
  };
};
