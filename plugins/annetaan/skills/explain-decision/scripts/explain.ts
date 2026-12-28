import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { askClaude } from "../../../scripts/ask-claude.ts";
import { pause } from "../../../scripts/clock.ts";
import { environment, git, run, runOk, saidBy } from "../../../scripts/command.ts";
import { fetchBranch } from "../../../scripts/fetch.ts";
import { macSleep, type MacSleep } from "../../../scripts/pmset.ts";
import { requiredGh } from "../../../scripts/pure/gh-version.ts";
import { versionText, type PluginVersion } from "../../../scripts/pure/version.ts";
import { settled, start } from "../../../scripts/command-line.ts";
import {
  command,
  many,
  matching,
  optional,
  text,
  type Form,
} from "../../../scripts/pure/arguments.ts";
import { Failure, statusLine, stop, type Output } from "../../../scripts/status.ts";
import { inTemporary } from "../../../scripts/temporary.ts";
import {
  drawPage,
  findBrowser,
  measurePage,
  NO_BROWSER,
  type Page,
} from "../../../scripts/browser.ts";
import { MAX_HEIGHT } from "../../../scripts/pure/page.ts";
import { countOf } from "../../../scripts/pure/text.ts";
import { addImages, targetOf } from "./add-image.ts";
import {
  altOf,
  ANSWER_SCHEMA,
  answerOf,
  asCommitted,
  commentIdOf,
  commentOf,
  hasExplanation,
  IMAGE,
  leftoversOf,
  materialText,
  nextOf,
  PAGE,
  pullRequestOf,
  selectionOf,
  sourceIssuesOf,
  takenOf,
  type Answer,
  type ClosedIssue,
  type DecisionIssue,
  type Leftover,
  type Material,
  type Selection,
} from "./pure/explanation.ts";
import {
  DECISION_FILE,
  EXPLANATION_VERSION,
  MATERIAL,
  promptFor,
  PULL_REQUEST_FILE,
  REPOSITORY,
  shorteningPromptFor,
  sourceIssueFile,
  type Materials,
} from "./pure/instructions.ts";

const MINUTE_MS = 60_000;
const RETRY_MINUTES = 10;
const EXPLAIN_MINUTES = 10;
const MAX_SHORTENINGS = 2;

const MATERIAL_FIELDS = "number,title,url,state,body";

const HOLDER = "explain-decision-";

type Place = { readonly nameWithOwner: string; readonly browser: string };

type Machine = MacSleep & Place;

const plugin = resolve(import.meta.dirname, "../../..");

const place = (): Place => {
  const gh = requiredGh(run(["gh", "--version"]).stdout);
  if (gh.kind === "old") {
    return stop("gh", gh.message);
  }
  const auth = run(["gh", "auth", "status"]);
  if (auth.code !== 0) {
    return stop("gh-auth", (auth.stderr.trim() || auth.stdout.trim()).split("\n")[0] ?? "");
  }
  const repository = run(["gh", "repo", "view", "--json", "nameWithOwner"]);
  if (repository.code !== 0) {
    return stop("repo", repository.stderr.trim());
  }
  const browser = findBrowser();
  if (browser === null) {
    return stop("chrome", NO_BROWSER);
  }
  const { nameWithOwner } = JSON.parse(repository.stdout) as {
    readonly nameWithOwner: string;
  };
  return { nameWithOwner, browser };
};

const machine = (): Machine => {
  const mac = macSleep();
  if (mac === null) {
    return stop(
      "macos",
      "pmset shows no sleep value under AC Power or no power source: explanations are written on macOS only",
    );
  }
  return { ...mac, ...place() };
};

const decisionIssues = (): readonly DecisionIssue[] =>
  JSON.parse(
    runOk([
      "gh",
      "issue",
      "list",
      "--label",
      "decision",
      "--state",
      "open",
      "--limit",
      "1000",
      "--json",
      `${MATERIAL_FIELDS},comments`,
    ]),
  ) as readonly DecisionIssue[];

const orFailure = <T>(work: () => T): T | Failure => {
  try {
    return work();
  } catch (error) {
    if (error instanceof Failure) {
      return error;
    }
    throw error;
  }
};

const say = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

const waitMinutes = (why: string, minutes: number): void => {
  const untilMs = Date.now() + minutes * MINUTE_MS;
  say(`${why}: waiting until ${new Date(untilMs).toLocaleString()}`);
  for (let now = Date.now(); now < untilMs; now = Date.now()) {
    pause(Math.min(MINUTE_MS, untilMs - now));
  }
};

const DEFAULT_HEAD = /^ref: refs\/heads\/(\S+)\tHEAD$/mu;

const originTip = (top: string): string => {
  const listed = run(["git", "-C", top, "ls-remote", "--symref", "origin", "HEAD"]);
  const branch = listed.code === 0 ? DEFAULT_HEAD.exec(listed.stdout)?.[1] : undefined;
  if (branch === undefined) {
    throw new Failure(`cannot tell origin's default branch: ${listed.stderr.trim()}`);
  }
  const fetched = fetchBranch(top, branch);
  if (fetched.code !== 0) {
    throw new Failure(`cannot fetch ${branch} from origin: ${fetched.stderr.trim()}`);
  }
  return git(top, ["rev-parse", `origin/${branch}`]).trim();
};

const writeRepository = (dir: string): void => {
  const top = git(".", ["rev-parse", "--show-toplevel"]).trim();
  const sha = originTip(top);
  const noAttributes = git(top, ["hash-object", "-t", "tree", "--stdin"]).trim();
  const settings = git(top, ["config", "--null", "--name-only", "--list"]).split("\0");
  inTemporary(HOLDER, (holder) => {
    const env = environment({
      GIT_INDEX_FILE: join(holder, "index"),
      GIT_ATTR_SOURCE: noAttributes,
    });
    git(top, ["read-tree", sha], { env });
    git(
      top,
      [
        ...asCommitted(settings).flatMap((setting) => ["-c", setting]),
        "checkout-index",
        "--all",
        "--force",
        `--prefix=${join(dir, REPOSITORY)}/`,
      ],
      { env },
    );
  });
};

type PullRequest = Material & { readonly closingIssuesReferences: readonly ClosedIssue[] };

const pullRequestIn = (body: string): PullRequest | null => {
  const number = pullRequestOf(body);
  if (number === null) {
    return null;
  }
  const shown = run([
    "gh",
    "pr",
    "view",
    String(number),
    "--json",
    `${MATERIAL_FIELDS},closingIssuesReferences`,
  ]);
  if (shown.code === 0) {
    return JSON.parse(shown.stdout) as PullRequest;
  }
  if (shown.stderr.includes("Could not resolve to a PullRequest")) {
    return null;
  }
  throw new Failure(`gh pr view ${number} failed, ${saidBy(shown)}`);
};

const writeMaterials = (issue: DecisionIssue, nameWithOwner: string, dir: string): Materials => {
  writeRepository(dir);
  mkdirSync(join(dir, MATERIAL));
  const write = (file: string, material: Material): void => {
    writeFileSync(join(dir, file), materialText(material));
  };
  write(DECISION_FILE, issue);
  const pullRequest = pullRequestIn(issue.body);
  if (pullRequest === null) {
    return { pullRequest: false, sourceIssues: [] };
  }
  write(PULL_REQUEST_FILE, pullRequest);
  const sources = sourceIssuesOf(pullRequest.closingIssuesReferences, nameWithOwner);
  for (const { number, url } of sources) {
    write(
      sourceIssueFile(number),
      JSON.parse(runOk(["gh", "issue", "view", url, "--json", MATERIAL_FIELDS])) as Material,
    );
  }
  return { pullRequest: true, sourceIssues: sources.map(({ number }) => number) };
};

const writePage = (prompt: string, dir: string): Answer => {
  const asked = askClaude({
    flags: [
      "--model",
      "sonnet",
      "--tools",
      "Read,Glob,Grep,Write",
      "--permission-mode",
      "acceptEdits",
      "--max-budget-usd",
      "2",
    ],
    schema: ANSWER_SCHEMA,
    prompt,
    cwd: dir,
    timeoutMs: EXPLAIN_MINUTES * MINUTE_MS,
  });
  if ("failure" in asked) {
    throw new Failure(`claude gave no explanation: ${asked.failure}`);
  }
  if (!existsSync(join(dir, PAGE))) {
    throw new Failure(`claude wrote no ${PAGE}`);
  }
  return answerOf(asked.answer as Answer);
};

type FittingPage = { readonly answer: Answer; readonly page: Page; readonly height: number };

const writeFittingPage = (
  materials: Materials,
  dir: string,
  { program, profile }: Omit<Page, "html">,
): FittingPage => {
  let prompt = promptFor(materials);
  for (let shortenings = 0; ; shortenings += 1) {
    const answer = writePage(prompt, dir);
    const page = { program, profile, html: readFileSync(join(dir, PAGE), "utf8") };
    const measured = measurePage(page);
    if (measured.kind === "not measurable") {
      throw new Failure("the page has no measurable height");
    }
    if (measured.kind === "fits") {
      return { answer, page, height: measured.height };
    }
    if (shortenings === MAX_SHORTENINGS) {
      throw new Failure(
        `the page is still ${measured.height} pixels tall after ${MAX_SHORTENINGS} shortenings, and an image holds at most ${MAX_HEIGHT}`,
      );
    }
    prompt = shorteningPromptFor(measured.height);
  }
};

const ownVersion = (): PluginVersion => {
  const { version } = JSON.parse(
    readFileSync(join(plugin, ".claude-plugin/plugin.json"), "utf8"),
  ) as { readonly version: string };
  return { version, released: basename(plugin) === version };
};

const explain = (issue: DecisionIssue, { nameWithOwner, browser }: Place): Answer =>
  inTemporary(HOLDER, (dir) => {
    const materials = writeMaterials(issue, nameWithOwner, dir);
    const answer = inTemporary(HOLDER, (profile) => {
      const fitting = writeFittingPage(materials, dir, { program: browser, profile });
      drawPage(fitting.page, fitting.height, join(dir, IMAGE));
      return fitting.answer;
    });
    const body = join(dir, "comment.md");
    writeFileSync(
      body,
      commentOf(issue.number, answer, {
        plugin: versionText(ownVersion()),
        explanation: EXPLANATION_VERSION,
      }),
    );
    const posted = run(
      [
        "gh",
        "issue",
        "comment",
        issue.url,
        "--body-file",
        body,
        "--attach",
        `./${IMAGE}#${altOf(issue.number)}`,
      ],
      { cwd: dir },
    );
    if (posted.code !== 0) {
      throw new Failure(`gh issue comment failed, ${saidBy(posted)}`);
    }
    return answer;
  });

type Named = Pick<DecisionIssue, "number" | "title" | "url">;

const commentDeleted = (full: string, id: number): void => {
  const result = run(["gh", "api", "-X", "DELETE", `repos/${full}/issues/comments/${id}`]);
  if (result.code !== 0 && !result.stderr.includes("HTTP 404")) {
    throw new Failure(`gh api -X DELETE comment ${id}: ${result.stderr.trim()}`);
  }
};

const explainAll = (place: Place, selection: Selection): string => {
  const explained: (Named & Answer & { readonly replaced: boolean })[] = [];
  const failed: (Named & { readonly message: string })[] = [];
  const deleted: string[] = [];
  const undeleted: (Leftover & { readonly message: string })[] = [];
  for (;;) {
    const issues = orFailure(decisionIssues);
    if (issues instanceof Failure) {
      waitMinutes(`cannot read the issues (${issues.message})`, RETRY_MINUTES);
      continue;
    }
    const tried = [...deleted, ...undeleted.map(({ url }) => url)];
    for (const leftover of leftoversOf(issues, selection, EXPLANATION_VERSION)) {
      if (tried.includes(leftover.url)) {
        continue;
      }
      const failure = orFailure(() => {
        commentDeleted(place.nameWithOwner, commentIdOf(leftover.url));
      });
      if (failure instanceof Failure) {
        undeleted.push({ ...leftover, message: failure.message });
        say(`#${leftover.number} keeps an old explanation: ${failure.message}`);
      } else {
        deleted.push(leftover.url);
        say(`#${leftover.number} lost an old explanation`);
      }
    }
    const next = nextOf(
      issues,
      selection,
      EXPLANATION_VERSION,
      [...explained, ...failed].map((issue) => issue.number),
    );
    if (next === undefined) {
      return statusLine({
        status: "ok",
        explained,
        failed,
        deleted: deleted.length,
        undeleted,
      });
    }
    const named: Named = { number: next.number, title: next.title, url: next.url };
    const answer = orFailure(() => explain(next, place));
    if (answer instanceof Failure) {
      failed.push({ ...named, message: answer.message });
      say(`#${next.number} failed: ${answer.message}`);
    } else {
      explained.push({ ...named, ...answer, replaced: hasExplanation(next) });
      say(`#${next.number} explained`);
    }
  }
};

type Waiting = {
  readonly left: number;
  readonly outdated: number;
  readonly leftover: number;
};

const waitingNow = (selection: Selection): Waiting => {
  const issues = decisionIssues();
  const taken = takenOf(issues, selection, EXPLANATION_VERSION);
  if (selection.kind === "issue" && taken.length === 0) {
    return stop("issue", `#${selection.number} is not an open issue labelled decision`);
  }
  return {
    left: taken.length,
    outdated: taken.filter(hasExplanation).length,
    leftover: leftoversOf(issues, selection, EXPLANATION_VERSION).length,
  };
};

const check = (selection: Selection): string => {
  const { sleep, power } = machine();
  const waiting = waitingNow(selection);
  const status = waiting.left === 0 && waiting.leftover === 0 ? "none" : "ready";
  return statusLine({ status, ...waiting, sleep, power });
};

const runAll = (selection: Selection): string => {
  const { sleep, ...place } = machine();
  if (waitingNow(selection).left > 0 && sleep !== 0) {
    return stop(
      "sleep",
      `this Mac sleeps after ${sleep} minutes on AC power: run sudo pmset -c sleep 0 first`,
    );
  }
  return explainAll(place, selection);
};

const addImage = (number: number | null): string => {
  const { browser } = place();
  const targets = number === null ? decisionIssues() : [targetOf(number)];
  return statusLine({ status: "ok", ...addImages(browser, targets) });
};

const selection = many(text("selection"));

const target = matching(
  "#<n>",
  (word) => (word.startsWith("#") ? countOf(word.slice(1)) : null),
  "# and a whole number from 1",
);

const FORM: Form<Output> = {
  script: "explain",
  lead: `<selection>, of check and run, is one of, each word one argument:
  all                     every open issue labelled decision that waits, oldest first; also with none
  #<n>                    issue <n>, open and labelled decision, even when it does not wait
  limit=<n> [old|latest]  the oldest (old, the default) or newest <n> of those that wait
<n> is a whole number from 1, with no leading zero. Any other words are a usage error.
An issue waits until it holds an explanation of the present version or a higher one, by anybody. An explanation
names its version in its last line, annetaan <plugin version> / explain-decision <version>.

Each prints one JSON object and exits 0. Exit 1 is a usage error or an unexpected failure, with
"explain: <message>" on stderr.`,
  commands: {
    check: command({
      about: `What is missing, what a run would do, and how this Mac sleeps.
{"status":"ready"|"none","left","outdated","leftover","sleep","power":"ac"|"battery"}. left: the issues
the selection takes. outdated: how many of them hold an explanation already, which the run replaces.
leftover: the comments to delete now, see run. none when left and leftover are 0. sleep: the minutes under
AC Power in pmset -g custom, 0 for never.`,
      takes: { selection },
      flags: {},
      run: (given) => check(settled(selectionOf(given.selection))),
    }),
    run: command({
      about: `Explain the open decision issues the selection takes, and delete the explanations of the user that a newer one
replaced.
{"status":"ok","explained":[{"number","title","url","choice","alternative","replaced"}],
"failed":[{"number","title","url","message"}],"deleted","undeleted":[{"number","url","message"}]}, once the
selection takes no more. choice: what was chosen and the main reason. alternative: the strongest alternative
and what it would do better, or that there is no serious one. replaced: the issue held an explanation
before. deleted: the number of comments deleted. undeleted: the comments that could not be deleted, url
being the comment's. It prints one line per step on stderr. It explains one issue after another with no wait, and waits
10 minutes when the issues cannot be read. A page too tall for its image is shortened, up to twice, each
time in one more session, and fails the issue when it still does not fit. A failed issue is not tried again
in the same run, and counts toward limit=<n>.
Where GitHub shows a present explanation the user posted, it deletes the user's other explanations of
that issue, those an earlier run left among them: of every open decision issue, or with #<n> of that one.
It deletes no comment of anybody else, and tries each comment once.`,
      takes: { selection },
      flags: {},
      run: (given) => runAll(settled(selectionOf(given.selection))),
    }),
    "add-image": command({
      about: `Draw the missing figures out of the hidden HTML beside each line > **Figure missing:** <alt text>, and put each
picture in its place: in every open issue labelled decision, lowest number first, or with #<n> in issue or
pull request <n>, whatever its state and labels. It works on any system with a browser.
{"status":"ok","added":[{"number","title","url","figure"}],"failed":[{"number","title","url","figure","why"}]}.
figure is the alt text. Both lists are empty when nothing was missing. It prints one line per figure on stderr.
Each figure is one edit of its own, on the body as it reads at that moment. A failed figure keeps its line and
its HTML, so the next call tries it again. One that somebody filled or removed meanwhile is in neither list.`,
      takes: { target: optional(target) },
      flags: {},
      run: (given) => addImage(given.target),
    }),
  },
  tail: `Stops: {"status":"stop","reason","message"} with reason
  macos    check and run only: pmset is missing, or shows no sleep value under AC Power or no power source
  gh       gh is missing or too old
  gh-auth  gh is not logged in
  repo     this directory belongs to no repository on GitHub
  chrome   no Google Chrome or Chromium was found, or ANNETAAN_CHROME names no program
  issue    check and run: #<n> is not an open issue labelled decision; add-image: #<n> cannot be read
  sleep    run only: left is not 0 and this Mac sleeps on AC power`,
};

start(import.meta.url, FORM);
