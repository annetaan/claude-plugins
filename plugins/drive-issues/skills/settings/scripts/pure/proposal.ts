import { splitLines } from "../../../../scripts/pure/text.ts";

export const WORKTREES = ".claude/worktrees";

export type OpenPull = {
  readonly number: number;
  readonly url: string;
  readonly headRefName: string;
};

const NAME = /^propose-([\w.-]+)$/u;

const BRANCHES = "drive-settings/";

const two = (n: number): string => String(n).padStart(2, "0");

export const stampOf = (now: Date): string =>
  `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;

export const freeName = (stamp: string, taken: readonly string[]): string => {
  const first = `propose-${stamp}`;
  const nameAt = (n: number): string => {
    const name = n === 1 ? first : `${first}-${n}`;
    return taken.includes(name) ? nameAt(n + 1) : name;
  };
  return nameAt(1);
};

export const branchOf = (name: string): string | null => {
  const stamp = NAME.exec(name)?.[1];
  return stamp === undefined ? null : `${BRANCHES}${stamp}`;
};

export const newestProposal = (
  pulls: readonly OpenPull[],
): { readonly number: number; readonly url: string } | null => {
  const [newest] = pulls
    .filter(({ headRefName }) => headRefName.startsWith(BRANCHES))
    .toSorted((a, b) => b.number - a.number);
  return newest === undefined ? null : { number: newest.number, url: newest.url };
};

export const missingLine = (text: string, line: string): string =>
  splitLines(text).includes(line)
    ? ""
    : `${text === "" || text.endsWith("\n") ? "" : "\n"}${line}\n`;
