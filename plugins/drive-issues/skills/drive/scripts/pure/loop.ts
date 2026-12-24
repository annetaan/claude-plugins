import { saidBy, type RunResult } from "../../../../scripts/command.ts";
import { field, isObject, parseJson } from "../../../../scripts/pure/pr-checks.ts";

export type LoopStep = {
  readonly next: "serve" | "retry" | "wait" | "end";
  readonly say: string;
};

const printable = (text: string): string => text.replaceAll(/(?!\n)\p{Cc}/gu, " ");

const textOf = (answer: unknown, key: "report" | "message"): string => {
  const text = field(answer, key);
  return typeof text === "string" ? printable(text) : "";
};

export const loopStep = (served: RunResult): LoopStep => {
  const answer = parseJson(served.stdout);
  if (!isObject(answer)) {
    return { next: "retry", say: printable(saidBy(served)) };
  }
  if (field(answer, "status") !== "stop") {
    return { next: "serve", say: textOf(answer, "report") };
  }
  const reason = field(answer, "reason");
  return {
    next: reason === "stopped" || reason === "not-drive" ? "end" : "wait",
    say: textOf(answer, "message"),
  };
};
