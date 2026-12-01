import { splitLines } from "../../../../scripts/pure/text.ts";

export type RemoteOutcome =
  | { readonly kind: "enabled"; readonly url: string }
  | { readonly kind: "active"; readonly url: string }
  | { readonly kind: "refused"; readonly line: string }
  | { readonly kind: "pending" };

const PROMPT = "❯";

const isRule = (line: string): boolean => /^─+$/u.test(line.trim());

const urlIn = (lines: readonly string[]): string | null =>
  /https:\/\/\S+/u.exec(lines.map((line) => line.trim()).join(""))?.[0] ?? null;

const boxOf = (
  lines: readonly string[],
): { readonly top: number; readonly bottom: number } | null => {
  const [top, bottom] = lines.flatMap((line, i) => (isRule(line) ? [i] : [])).slice(-2);
  return top === undefined || bottom === undefined ? null : { top, bottom };
};

const blankAfter = (lines: readonly string[], from: number): number => {
  const blank = lines.findIndex((line, i) => i > from && line.trim() === "");
  return blank === -1 ? lines.length : blank;
};

const unspaced = (text: string): string => text.replace(/\s/gu, "");

export const promptText = (screen: string): string | null => {
  const lines = splitLines(screen);
  const box = boxOf(lines);
  if (box === null) {
    return null;
  }
  const [first, ...rest] = lines.slice(box.top + 1, box.bottom);
  const opened = first?.trimStart();
  if (opened === undefined || !opened.startsWith(PROMPT)) {
    return null;
  }
  return [opened.slice(PROMPT.length), ...rest]
    .map((line) => line.trim())
    .join("\n")
    .trim();
};

const dialogUrl = (lines: readonly string[]): string | null => {
  const title = lines.findIndex((line) => line.trim() === "Remote Control");
  if (title === -1) {
    return null;
  }
  const end = lines.findIndex((line, i) => i > title && line.includes("Disconnect this session"));
  if (end === -1) {
    return null;
  }
  return urlIn(lines.slice(title + 1, end))?.replace(/\.$/u, "") ?? null;
};

const transcriptOf = (lines: readonly string[]): readonly string[] =>
  lines.slice(0, boxOf(lines)?.top ?? lines.length);

const echoesOf = (transcript: readonly string[], name: string): readonly number[] => {
  const command = unspaced(`${PROMPT}/remote-control ${name}`);
  return transcript.flatMap((line, i) =>
    line.trimStart().startsWith(PROMPT) &&
    unspaced(transcript.slice(i, blankAfter(transcript, i)).join("")) === command
      ? [i]
      : [],
  );
};

export const remoteOutcome = (before: string, after: string, name: string): RemoteOutcome => {
  const lines = splitLines(after);
  const active = dialogUrl(lines);
  if (active !== null) {
    return { kind: "active", url: active };
  }
  const transcript = transcriptOf(lines);
  const echoes = echoesOf(transcript, name);
  const echo = echoes.at(-1);
  if (
    echo === undefined ||
    echoes.length <= echoesOf(transcriptOf(splitLines(before)), name).length
  ) {
    return { kind: "pending" };
  }
  const next = transcript.findIndex(
    (line, i) => i > blankAfter(transcript, echo) && line.trim() !== "",
  );
  const said = transcript[next];
  if (said === undefined) {
    return { kind: "pending" };
  }
  if (!said.trim().startsWith("/remote-control is active")) {
    return { kind: "refused", line: said.trim() };
  }
  const url = urlIn(transcript.slice(next, blankAfter(transcript, next)));
  return url === null ? { kind: "refused", line: said.trim() } : { kind: "enabled", url };
};
