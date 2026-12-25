import type { Read } from "../../../../scripts/pure/arguments.ts";
import { type GraphqlComment, recordedBy } from "./record.ts";

export type Targets = {
  readonly numbers: readonly number[];
  readonly search: string | null;
  readonly all: boolean;
  readonly unrecorded: boolean;
};

export type PullRequestNode = {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly url: string;
  readonly comments: { readonly nodes: readonly GraphqlComment[] };
};

export type PullRequestRow = {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly url: string;
  readonly recordedBy: "me" | "other" | null;
  readonly recorded: boolean;
};

const NUMBER = /^#?([0-9]+)$/u;
const RANGE = /^#?([0-9]+)-#?([0-9]+)$/u;

const byNumber = (a: number, b: number): number => a - b;

export const parseNumber = (arg: string): number | null => {
  const match = NUMBER.exec(arg);
  return match === null ? null : Number(match[1]);
};

export const parseNumbers = (word: string): readonly number[] | null => {
  const single = parseNumber(word);
  if (single !== null) {
    return [single];
  }
  const range = RANGE.exec(word);
  if (range === null) {
    return null;
  }
  const [from, to] = [Number(range[1]), Number(range[2])].toSorted(byNumber);
  return from === undefined || to === undefined
    ? null
    : Array.from({ length: to - from + 1 }, (_, at) => from + at);
};

export const targetsOf = ({ numbers, search, all, unrecorded }: Targets): Read<Targets> => {
  const none = numbers.length === 0 && search === null && !all;
  return none && !unrecorded
    ? { problem: "name pull requests, --search, --all or --unrecorded" }
    : {
        value: {
          numbers: [...new Set(numbers)].toSorted(byNumber),
          search,
          all: all || none,
          unrecorded,
        },
      };
};

export const recordRow = (node: PullRequestNode, me: string | null): PullRequestRow => {
  const by = recordedBy(node.comments.nodes, me);
  return {
    number: node.number,
    title: node.title,
    state: node.state,
    url: node.url,
    recordedBy: by,
    recorded: by === "me",
  };
};

export const chooseTargets = (
  numbers: readonly number[],
  info: ReadonlyMap<number, PullRequestRow>,
  all: boolean,
  unrecorded: boolean,
): { readonly prs: readonly PullRequestRow[]; readonly notPullRequests: readonly number[] } => {
  const chosen = all
    ? [...info.values()]
    : numbers.flatMap((n) => {
        const row = info.get(n);
        return row === undefined ? [] : [row];
      });
  const prs = chosen.toSorted((a, b) => byNumber(a.number, b.number));
  return {
    prs: unrecorded ? prs.filter((row) => row.recordedBy === null) : prs,
    notPullRequests: numbers.filter((n) => !info.has(n)).toSorted(byNumber),
  };
};
