import { lint, roadmapOf, type LintCode, type RoadmapLine } from "./issue-body.ts";

type State = "OPEN" | "CLOSED";

type Nodes<T> = { readonly nodes: readonly T[] };

type BlockerNode = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly state: State;
  readonly stateReason: string | null;
};

export type PlannedIssueNode = BlockerNode & {
  readonly body: string | null;
  readonly labels: Nodes<{ readonly name: string }>;
  readonly blockedBy: Nodes<BlockerNode>;
};

type Waited = BlockerNode & { readonly merged: boolean };

export type PlannedIssue = {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly state: State;
  readonly stateReason: string | null;
  readonly labels: readonly string[];
  readonly waitsOn: readonly Waited[];
  readonly startable: boolean;
  readonly roadmap: RoadmapLine | null;
  readonly lint: readonly LintCode[];
};

export const plannedIssueView = (node: PlannedIssueNode): PlannedIssue => {
  const waitsOn = node.blockedBy.nodes
    .map(({ number, title, url, state, stateReason }): Waited => ({
      number,
      title,
      url,
      state,
      stateReason,
      merged: state === "CLOSED" && stateReason === "COMPLETED",
    }))
    .toSorted((a, b) => a.number - b.number);
  return {
    number: node.number,
    title: node.title,
    url: node.url,
    state: node.state,
    stateReason: node.stateReason,
    labels: node.labels.nodes.map((label) => label.name),
    waitsOn,
    startable: node.state === "OPEN" && waitsOn.every((w) => w.merged),
    roadmap: roadmapOf(node.body),
    lint: lint(node.body).reasons.map(({ code }) => code),
  };
};
