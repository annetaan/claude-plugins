import { start } from "../../../scripts/command-line.ts";
import { openPulls, proposeIn, type ProposeText } from "../../../scripts/proposals.ts";
import { command, required, text, type Form } from "../../../scripts/pure/arguments.ts";
import { newestProposal } from "../../../scripts/pure/proposal.ts";
import { statusLine, stop, type Output } from "../../../scripts/status.ts";
import { located } from "../../../scripts/worktrees.ts";

const find = (prefix: string, base: string): string =>
  statusLine({ status: "ok", pr: newestProposal(prefix, openPulls(located(), base)) });

const open = (name: string, base: string, proposed: ProposeText): string => {
  const result = proposeIn(located(), name, base, proposed);
  switch (result.kind) {
    case "opened":
      return statusLine({
        status: "ok",
        branch: result.branch,
        number: result.number,
        url: result.url,
      });
    case "unchanged":
      return stop("unchanged", result.message);
    case "exists":
      return stop("exists", result.message, {
        number: result.number,
        url: result.url,
        branch: result.branch,
      });
    case "push-failed":
    case "create-failed":
      return stop(result.kind, result.message, { branch: result.branch });
  }
};

const FORM: Form<Output> = {
  script: "proposal",
  lead: `Every subcommand prints one JSON object with "status" and exits 0. "stop" carries "reason" and "message".
Exit 1 means a usage error or an unexpected failure.`,
  commands: {
    find: command({
      about: "The newest open pull request into <base> from a branch <prefix>/*, or null.",
      takes: { prefix: required(text("prefix")), base: required(text("base")) },
      flags: {},
      run: ({ prefix, base }) => find(prefix, base),
    }),
    open: command({
      about: `In the propose-* worktree <name>, commit <path> alone on <prefix>/<stamp>, push it and open a pull request
into <base>.`,
      takes: { name: required(text("name")), base: required(text("base")) },
      flags: {
        "--prefix": required(text("prefix")),
        "--path": required(text("path")),
        "--subject": required(text("subject")),
        "--title": required(text("title")),
        "--body": required(text("file")),
      },
      run: ({ name, base, ...given }) =>
        open(name, base, {
          prefix: given["--prefix"],
          path: given["--path"],
          subject: given["--subject"],
          title: given["--title"],
          body: given["--body"],
        }),
    }),
  },
  tail: "",
};

start(import.meta.url, FORM);
