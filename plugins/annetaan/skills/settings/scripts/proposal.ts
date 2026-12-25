import { hasBranch, revParse } from "../../../scripts/clone.ts";
import { git, run } from "../../../scripts/command.ts";
import { start } from "../../../scripts/command-line.ts";
import { openPulls, proposalAt, proposeIn, type ProposeText } from "../../../scripts/proposals.ts";
import { command, present, required, text, type Form } from "../../../scripts/pure/arguments.ts";
import { newestProposal } from "../../../scripts/pure/proposal.ts";
import { SETTINGS_PATH } from "../../../scripts/pure/settings-file.ts";
import { splitLines } from "../../../scripts/pure/text.ts";
import { statusLine, stop, type Output } from "../../../scripts/status.ts";
import { uncommittedIn } from "../../../scripts/uncommitted.ts";
import { located, removeWorktree } from "../../../scripts/worktrees.ts";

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

const changesIn = (wt: string): readonly string[] => [
  ...uncommittedIn(wt, null).lost,
  ...splitLines(
    git(wt, ["ls-files", "--others", "--ignored", "--exclude-standard", "--", SETTINGS_PATH]),
  ),
];

const isOnOrigin = (wt: string, branch: string, tip: string): boolean =>
  git(wt, ["rev-list", "--count", tip, "--not", "--remotes=origin"]).trim() === "0" ||
  run(["git", "-C", wt, "ls-remote", "origin", `refs/heads/${branch}`]).stdout.startsWith(
    `${tip}\t`,
  );

const remove = (name: string, discard: boolean): string => {
  const main = located();
  const { wt, branch } = proposalAt(main, "settings", name);
  const branched = hasBranch(main, branch);
  if (!discard) {
    const changes = changesIn(wt);
    if (changes.length > 0) {
      stop("unpushed", `${wt} holds changes that are not committed: ${changes.join(", ")}`);
    }
    const unpushed = [
      { ref: "HEAD", tip: revParse(wt, "HEAD") },
      ...(branched ? [{ ref: branch, tip: revParse(main, `refs/heads/${branch}`) }] : []),
    ].filter(({ tip }) => !isOnOrigin(wt, branch, tip));
    if (unpushed.length > 0) {
      const refs = unpushed.map(({ ref }) => ref).join(" and ");
      stop("unpushed", `${wt} holds a commit that is not on origin, at ${refs}`);
    }
  }
  removeWorktree(main, wt, discard);
  if (branched) {
    git(main, ["branch", "--quiet", "-D", branch]);
  }
  return statusLine({ status: "ok" });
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
    remove: command({
      about: `Remove the propose-* worktree <name> and its local branch settings/<stamp>, and leave origin alone. It stops
with unpushed, and removes nothing, when the worktree holds an uncommitted change or a commit that is not on origin.
--discard removes both all the same.`,
      takes: { name: required(text("name")) },
      flags: { "--discard": present },
      run: (given) => remove(given.name, given["--discard"]),
    }),
  },
  tail: "",
};

start(import.meta.url, FORM);
