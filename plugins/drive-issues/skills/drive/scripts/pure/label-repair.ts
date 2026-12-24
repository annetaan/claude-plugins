import { RETURNED_PREFIX } from "./return-comment.ts";
import { sameLogin } from "./claim.ts";

export type LabelEvent = {
  readonly event: string;
  readonly actor: string | null;
  readonly label: string | null;
  readonly body: string | null;
};

export const askOfLostReturn = (events: readonly LabelEvent[], login: string): boolean => {
  const at = events.findLastIndex((event) => event.event === "labeled" && event.label === "ask");
  const actor = events[at]?.actor ?? null;
  if (actor === null || sameLogin(actor, login)) {
    return false;
  }
  const before = events.slice(0, at).findLast((event) => sameLogin(event.actor, actor));
  return before?.event === "commented" && before.body?.startsWith(RETURNED_PREFIX) === true;
};
