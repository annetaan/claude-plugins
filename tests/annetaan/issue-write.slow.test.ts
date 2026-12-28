import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { codesOf } from "./lint-codes.ts";
import { createdIssue, LABELS } from "../../plugins/annetaan/scripts/pure/github-issue.ts";
import { fingerprintOf } from "../../plugins/annetaan/scripts/pure/file-list.ts";
import { LABELS as DRIVE_LABELS } from "../../plugins/drive-issues/scripts/pure/labels.ts";
import { temporaryDirectory } from "../helpers/git-repository.ts";

const scripts = join(import.meta.dirname, "../../plugins/annetaan/scripts");
const script = join(scripts, "issue.sh");

const tmp = temporaryDirectory("issue-write");

const bin = join(tmp, "bin");
const fake = join(tmp, "fake");
mkdirSync(bin);
writeFileSync(
  join(bin, "gh"),
  `#!/usr/bin/env bash
FAKE='${fake}'
case "$1 $2" in
  "repo view") echo o/r; exit 0 ;;
  "api user") if [ -e "$FAKE/login" ]; then cat "$FAKE/login"; else echo me; fi; exit 0 ;;
esac
echo "$*" >> "$FAKE/gh.log"
case "$1 $2" in
  "issue view")
    case "$3" in
      https://github.com/o/r/issues/*) cat "$FAKE/view-\${3##*/}" ;;
      *) cat "$FAKE/view-$3" ;;
    esac ;;
  "label create")
    if [ -e "$FAKE/label-fail" ]; then echo "HTTP 403: no access" >&2; exit 1; fi
    if grep -qxF -- "$3" "$FAKE/labels"; then
      echo "label with name \\"$3\\" already exists; use \\\`--force\\\` to update its color and description" >&2
      exit 1
    fi ;;
  "issue create")
    if [ -e "$FAKE/create-fail" ]; then echo "the repository has disabled issues" >&2; exit 1; fi
    case " $* " in *" --body-file - "*) cat > "$FAKE/body-$(cat "$FAKE/next")" ;; esac
    echo "https://github.com/o/r/issues/$(cat "$FAKE/next")" ;;
  "issue edit")
    if [ -e "$FAKE/view-$3.after" ]; then cp "$FAKE/view-$3.after" "$FAKE/view-$3"; fi ;;
  "issue comment")
    if [ -e "$FAKE/comment-fail" ]; then echo "HTTP 502" >&2; exit 1; fi
    case " $* " in *" --body-file - "*) cat > "$FAKE/posted-$3" ;; esac
    echo "https://github.com/o/r/issues/$3#issuecomment-1" ;;
  "api -X")
    case " $* " in *" body=@- "*) cat > "$FAKE/patched" ;; esac ;;
  "api repos/{owner}/{repo}/issues/"*)
    jq="\${@: -1}"; marker="\${jq#*startswith(\\"}"; marker="\${marker%%\\")*}"
    grep -F -- "\\"body\\":\\"$marker" "$FAKE/comments" || true ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`,
  { mode: 0o755 },
);

const env = { ...process.env, PATH: `${bin}:${process.env["PATH"] ?? ""}` };

type Ran = { readonly code: number | null; readonly stdout: string; readonly stderr: string };

const issue = (...args: readonly string[]): Ran => {
  const result = spawnSync("bash", [script, ...args], { cwd: tmp, env, encoding: "utf8" });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
};

const printed = (result: Ran): Record<string, unknown> => {
  assert.equal(result.code, 0, result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const read = (path: string): string => readFileSync(path, "utf8");

const lines = (path: string): readonly string[] =>
  read(path)
    .split("\n")
    .filter((l) => l !== "");

const ghLog = (): readonly string[] => lines(join(fake, "gh.log"));

const writes = (): readonly string[] => ghLog().filter((l) => !l.startsWith("issue view "));

const logged = (line: string): boolean => ghLog().includes(line);

const clearLog = (): void => {
  writeFileSync(join(fake, "gh.log"), "");
};

const ISSUE_TEXT = { title: "Retry failed jobs", body: "Jobs fail.\r\n\r\nRetry them.\r\n" };

const view = (n: number, state: string): void => {
  writeFileSync(join(fake, `view-${n}`), `${JSON.stringify({ state, ...ISSUE_TEXT })}\n`);
};

const takeView = (
  n: number,
  {
    state = "OPEN",
    labels = [],
    assignees = [],
    url = `https://github.com/o/r/issues/${n}`,
  }: {
    readonly state?: string;
    readonly labels?: readonly string[];
    readonly assignees?: readonly string[];
    readonly url?: string;
  } = {},
  file = `view-${n}`,
): void => {
  writeFileSync(
    join(fake, file),
    `${JSON.stringify({
      number: n,
      url,
      state,
      labels: labels.map((name) => ({ name })),
      assignees: assignees.map((login) => ({ login })),
    })}\n`,
  );
};

const setup = (): void => {
  rmSync(fake, { recursive: true, force: true });
  mkdirSync(fake);
  for (const name of ["gh.log", "labels", "comments"]) {
    writeFileSync(join(fake, name), "");
  }
  writeFileSync(join(fake, "next"), "7\n");
  view(5, "CLOSED");
  view(9, "OPEN");
};

const file = (name: string, text: string): string => {
  const path = join(tmp, name);
  writeFileSync(path, text);
  return path;
};

const bodyMd = file("body.md", "## Goal\n\nRetry failed jobs.\n");
const plannedMd = file(
  "planned.md",
  "## Goal\n\nRetry failed jobs.\n\n## Design\n\nA retry loop.\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nNothing.\n",
);
const nodesignMd = file(
  "nodesign.md",
  "## Goal\n\nG.\n\n## Decisions\n\nNone.\n\n## Out of scope\n\nNothing.\n",
);
test("every label description is within 100 characters and the Labels table lists those of both plugins", () => {
  const all = { ...LABELS, ...DRIVE_LABELS };
  assert.deepEqual(DRIVE_LABELS.ask, LABELS.ask);
  const long = Object.entries(all).filter(([, [, text]]) => text.length > 100);
  assert.deepEqual(long, []);
  const doc = read(join(import.meta.dirname, "../../plugins/annetaan/shared/between-skills.md"));
  const section = doc.split("## Labels\n")[1]?.split("\n## ")[0] ?? "";
  const rows = Object.fromEntries(
    [...section.matchAll(/^\| `([^`]+)` \| (.+) \|$/gm)].map((m) => [m[1], m[2]]),
  );
  const want = Object.fromEntries(Object.entries(all).map(([name, [, text]]) => [name, text]));
  assert.deepEqual(rows, want);
});

const doingDescription = "Work has started: a person's run took this issue.";

const assignThenLabel = (n: number): readonly string[] => [
  `issue edit ${n} --add-assignee me`,
  `issue edit ${n} --add-label doing`,
];

const edits = (): readonly string[] => ghLog().filter((l) => l.startsWith("issue edit"));

test("take assigns the issue to the user's login, then labels it doing, creating the label when missing", () => {
  setup();
  takeView(12);
  const out = printed(issue("take", "12"));
  assert.deepEqual(
    [out["status"], out["number"], out["url"]],
    ["ok", 12, "https://github.com/o/r/issues/12"],
  );
  assert.ok(logged(`label create doing --color 1D76DB --description ${doingDescription}`));
  assert.deepEqual(edits(), assignThenLabel(12));
});

test("take reuses an existing doing label", () => {
  setup();
  writeFileSync(join(fake, "labels"), "doing\n");
  takeView(12);
  assert.equal(printed(issue("take", "12"))["status"], "ok");
  assert.ok(!ghLog().some((l) => l.includes("--force")));
  assert.deepEqual(edits(), assignThenLabel(12));
});

test("take accepts the issue URL of this repository and refuses another repository's with other-repo", () => {
  setup();
  takeView(12);
  for (const url of ["https://github.com/o/r/issues/12", "https://github.com/O/R/issues/12/"]) {
    clearLog();
    const out = printed(issue("take", url));
    assert.deepEqual([out["status"], out["number"]], ["ok", 12], url);
    assert.deepEqual(edits(), assignThenLabel(12), url);
  }
  clearLog();
  const out = printed(issue("take", "https://github.com/x/y/issues/12"));
  assert.deepEqual(
    [out["status"], out["reason"], out["message"]],
    ["stop", "other-repo", "#12 is an issue of x/y, not of o/r"],
  );
  assert.deepEqual(ghLog(), []);
});

test("take stops closed and not-an-issue, and writes nothing", () => {
  setup();
  takeView(12, { state: "CLOSED" });
  takeView(13, { url: "https://github.com/o/r/pull/13" });
  takeView(16, { url: "https://github.com/o/issues/pull/16" });
  takeView(17, { url: "https://github.com/issues/r/pull/17" });
  const cases: readonly (readonly [string, string, string])[] = [
    ["12", "closed", "#12 is closed"],
    ["13", "not-an-issue", "#13 is a pull request"],
    ["16", "not-an-issue", "#16 is a pull request"],
    ["17", "not-an-issue", "#17 is a pull request"],
  ];
  for (const [n, reason, message] of cases) {
    const out = printed(issue("take", n));
    assert.deepEqual([out["status"], out["reason"], out["message"]], ["stop", reason, message]);
  }
  assert.deepEqual(writes(), []);
});

test("take assigns the login gh api user reads, reads the assignees and labels again, and only then adds doing", () => {
  setup();
  writeFileSync(join(fake, "login"), "octo\n");
  takeView(12);
  assert.equal(printed(issue("take", "12"))["status"], "ok");
  assert.deepEqual(ghLog(), [
    "issue view 12 --json number,url,state,labels,assignees",
    "issue edit 12 --add-assignee octo",
    "issue view 12 --json assignees,labels",
    `label create doing --color 1D76DB --description ${doingDescription}`,
    "issue edit 12 --add-label doing",
  ]);
});

const askStop = {
  status: "stop",
  reason: "ask",
  message: "#12 is labelled ask: it waits on an answer. Remove the label once it is answered",
};

test("take stops ask on an issue labelled ask and assigned to nobody, and writes nothing", () => {
  setup();
  for (const labels of [["ask"], ["ask", "doing"]]) {
    clearLog();
    takeView(12, { labels });
    assert.deepEqual(printed(issue("take", "12")), askStop);
    assert.deepEqual(writes(), []);
  }
});

test("take on an issue labelled ask and assigned to the user adds only doing", () => {
  setup();
  takeView(12, { assignees: ["me"], labels: ["ask"] });
  assert.equal(printed(issue("take", "12"))["status"], "ok");
  assert.deepEqual(edits(), ["issue edit 12 --add-label doing"]);
});

test("take that finds ask on its second read takes the user's login off, stops ask and never adds doing", () => {
  setup();
  takeView(12);
  takeView(12, { assignees: ["me"], labels: ["ask"] }, "view-12.after");
  assert.deepEqual(printed(issue("take", "12")), askStop);
  assert.deepEqual(edits(), [
    "issue edit 12 --add-assignee me",
    "issue edit 12 --remove-assignee me",
  ]);
});

test("take stops assigned on an issue someone else is assigned to, with self when the user is too, and writes nothing", () => {
  setup();
  takeView(12, { assignees: ["Alice"] });
  takeView(13, { assignees: ["alice", "ME"], labels: ["doing"] });
  takeView(14, { assignees: ["bob", "carol"] });
  const cases: readonly (readonly [string, readonly string[], boolean, string])[] = [
    ["12", ["Alice"], false, "#12 is assigned to Alice"],
    ["13", ["alice"], true, "#13 is assigned to alice"],
    ["14", ["bob", "carol"], false, "#14 is assigned to bob, carol"],
  ];
  for (const [n, assignees, self, message] of cases) {
    const out = printed(issue("take", n));
    assert.deepEqual(out, {
      status: "stop",
      reason: "assigned",
      message,
      login: "me",
      assignees,
      self,
    });
  }
  assert.deepEqual(writes(), []);
});

test("take on an issue the user alone is assigned to and labelled doing prints ok and writes nothing", () => {
  setup();
  takeView(12, { assignees: ["Me"], labels: ["doing"] });
  const out = printed(issue("take", "12"));
  assert.deepEqual(out, {
    status: "ok",
    number: 12,
    url: "https://github.com/o/r/issues/12",
    driven: false,
  });
  assert.deepEqual(ghLog(), ["issue view 12 --json number,url,state,labels,assignees"]);
});

test("take on an issue missing only doing or only the user's assignment writes only that one", () => {
  setup();
  takeView(12, { assignees: ["me"] });
  assert.equal(printed(issue("take", "12"))["status"], "ok");
  assert.deepEqual(writes(), [
    `label create doing --color 1D76DB --description ${doingDescription}`,
    "issue edit 12 --add-label doing",
  ]);
  clearLog();
  takeView(13, { labels: ["doing"] });
  assert.equal(printed(issue("take", "13"))["status"], "ok");
  assert.deepEqual(writes(), ["issue edit 13 --add-assignee me"]);
});

test("take that finds another assignee on its second read stops assigned with self after one write", () => {
  setup();
  takeView(12);
  takeView(12, { assignees: ["me", "bob"], labels: ["ask"] }, "view-12.after");
  const out = printed(issue("take", "12"));
  assert.deepEqual(out, {
    status: "stop",
    reason: "assigned",
    message: "#12 is assigned to bob",
    login: "me",
    assignees: ["bob"],
    self: true,
  });
  assert.deepEqual(edits(), ["issue edit 12 --add-assignee me"]);
  assert.ok(logged("issue view 12 --json assignees,labels"));
});

const issueUrl = (n: number): string => `https://github.com/o/r/issues/${n}`;

test("take --express on an issue the login holds under driving writes nothing and prints driven true", () => {
  setup();
  const cases: readonly (readonly [string, readonly string[]])[] = [
    ["me", ["driving"]],
    ["Me", ["driving"]],
    ["me", ["driving", "ask"]],
  ];
  for (const [holder, labels] of cases) {
    clearLog();
    takeView(12, { assignees: [holder], labels });
    assert.deepEqual(
      printed(issue("take", issueUrl(12), "--express")),
      { status: "ok", number: 12, url: issueUrl(12), driven: true },
      `${holder} ${labels.join(" ")}`,
    );
    assert.deepEqual(writes(), []);
  }
});

test("take without --express on the same issue adds doing and prints driven false", () => {
  setup();
  writeFileSync(join(fake, "labels"), "doing\n");
  takeView(12, { assignees: ["me"], labels: ["driving"] });
  assert.deepEqual(printed(issue("take", "12")), {
    status: "ok",
    number: 12,
    url: issueUrl(12),
    driven: false,
  });
  assert.deepEqual(edits(), ["issue edit 12 --add-label doing"]);
});

test("take --express on an issue the drive does not hold goes on as a person's run", () => {
  const addDoing = "issue edit 12 --add-label doing";
  const cases: readonly (readonly [readonly string[], readonly string[], readonly string[]])[] = [
    [[], [], assignThenLabel(12)],
    [[], ["driving"], assignThenLabel(12)],
    [["me"], [], [addDoing]],
    [["me"], ["driving", "doing"], []],
  ];
  for (const [assignees, labels, wanted] of cases) {
    setup();
    takeView(12, { assignees, labels });
    const given = JSON.stringify([assignees, labels]);
    assert.deepEqual(
      printed(issue("take", "--express", "12")),
      { status: "ok", number: 12, url: issueUrl(12), driven: false },
      given,
    );
    assert.deepEqual(edits(), wanted, given);
  }
  setup();
  takeView(12, { labels: ["ask", "driving"] });
  assert.deepEqual(printed(issue("take", "12", "--express")), askStop);
  for (const assignees of [["bob"], ["me", "bob"]]) {
    takeView(12, { assignees, labels: ["driving"] });
    assert.equal(printed(issue("take", "12", "--express"))["reason"], "assigned");
  }
  assert.deepEqual(writes(), []);
});

test("take refuses a malformed argument as a usage error", () => {
  setup();
  for (const arg of ["abc", "0", "#12", "https://github.com/o/r/pull/12"]) {
    const result = issue("take", arg);
    assert.equal(result.code, 1, arg);
    assert.equal(result.stdout, "", arg);
    assert.match(result.stderr, /^issue: <n>\|<url>: not an issue number or URL: /m, arg);
  }
  assert.deepEqual(ghLog(), []);
});

test("open files the issue labelled doing and assigned to @me in one write, creating the label when missing", () => {
  setup();
  const out = printed(issue("open", "--title", "Retry failed jobs", "--body", bodyMd));
  assert.deepEqual(
    [out["status"], out["number"], out["url"]],
    ["ok", 7, "https://github.com/o/r/issues/7"],
  );
  assert.deepEqual(writes(), [
    `label create doing --color 1D76DB --description ${doingDescription}`,
    `issue create --title Retry failed jobs --label doing --assignee @me --body-file ${bodyMd}`,
  ]);
});

test("open files a title that starts with --, then a plain one", () => {
  setup();
  for (const title of ["--foo is ignored", "Retry failed jobs"]) {
    assert.equal(printed(issue("open", "--title", title, "--body", bodyMd))["status"], "ok");
    assert.ok(
      logged(`issue create --title ${title} --label doing --assignee @me --body-file ${bodyMd}`),
      title,
    );
  }
});

test("open reuses an existing doing label", () => {
  setup();
  writeFileSync(join(fake, "labels"), "doing\n");
  assert.equal(printed(issue("open", "--title", "T", "--body", bodyMd))["status"], "ok");
  assert.ok(!ghLog().some((l) => l.includes("--force")));
  assert.equal(ghLog().filter((l) => l.startsWith("issue create")).length, 1);
});

test("open refuses an empty title or a missing body as a usage error and writes nothing", () => {
  setup();
  const cases: readonly (readonly [readonly string[], RegExp])[] = [
    [["--title", "", "--body", bodyMd], /^issue: --title: the title is empty$/m],
    [["--title", "  ", "--body", bodyMd], /^issue: --title: the title is empty$/m],
    [["--body", bodyMd], /^issue: missing --title$/m],
    [["--title", "T"], /^issue: missing --body$/m],
    [["--title", "T", "--body", join(tmp, "missing.md")], /^issue: --body: no such file: /m],
  ];
  for (const [args, message] of cases) {
    const result = issue("open", ...args);
    assert.equal(result.code, 1, args.join(" "));
    assert.equal(result.stdout, "", args.join(" "));
    assert.match(result.stderr, message, args.join(" "));
  }
  assert.deepEqual(ghLog(), []);
});

test("open exits 1 with gh's message when the issue cannot be filed", () => {
  setup();
  writeFileSync(join(fake, "create-fail"), "");
  const result = issue("open", "--title", "T", "--body", bodyMd);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(
    result.stderr,
    /^issue: gh issue create --title T --label doing --assignee @me --body-file \S+ failed: the repository has disabled issues$/m,
  );
});

test("open exits 1 with gh's message and files no issue when the label cannot be created", () => {
  setup();
  writeFileSync(join(fake, "label-fail"), "");
  const result = issue("open", "--title", "T", "--body", bodyMd);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^issue: cannot create the label doing: HTTP 403: no access$/m);
  assert.deepEqual(ghLog(), [
    `label create doing --color 1D76DB --description ${doingDescription}`,
  ]);
});

test("createdIssue reads the number and the URL from the last line, with or without a trailing slash", () => {
  const url = "https://github.com/o/r/issues/7";
  assert.deepEqual(createdIssue(`Creating issue in o/r\n${url}\n`), { number: 7, url });
  assert.deepEqual(createdIssue(`${url}/\n`), { number: 7, url: `${url}/` });
});

test("planned files the issue with the Roadmap: line above the body in one write", () => {
  setup();
  const out = printed(
    issue(
      "planned",
      "--title",
      "Retry",
      "--blocked-by",
      "3,4",
      "--roadmap",
      "docs/roadmap.md",
      "Retry settings",
      "--body",
      plannedMd,
    ),
  );
  assert.deepEqual(out, { status: "ok", number: 7, url: "https://github.com/o/r/issues/7" });
  assert.deepEqual(
    writes().map((l) => l.split(" ").slice(0, 3).join(" ")),
    ["label create planned", "issue create --label"],
  );
  assert.ok(logged("issue create --label planned --title Retry --body-file - --blocked-by 3,4"));
  assert.equal(
    read(join(fake, "body-7")),
    `Roadmap: \`docs/roadmap.md\` Retry settings\n\n${read(plannedMd)}`,
  );
});

test("planned without --roadmap files the body as it is and no blocked-by", () => {
  setup();
  const out = printed(issue("planned", "--title", "Retry", "--body", plannedMd));
  assert.equal(out["status"], "ok");
  assert.ok(logged("issue create --label planned --title Retry --body-file -"));
  assert.equal(read(join(fake, "body-7")), read(plannedMd));
});

test("a planned issue body that fails the lint stops lint and writes nothing", () => {
  setup();
  const out = printed(issue("planned", "--title", "Retry", "--body", nodesignMd));
  assert.deepEqual(
    [out["status"], out["reason"], codesOf(out["reasons"])],
    ["stop", "lint", ["sections"]],
  );
  assert.deepEqual(ghLog(), []);
});

const DESIGN_HEAD = `**[workflow]** Design\n\nIssue text: ${fingerprintOf(ISSUE_TEXT)}\n\n`;

const FILES = "## Files\n\n- `src/retry.ts`: section retryAfter\n- `src/queue.ts`: wide\n";

const writesNoRead = (): readonly string[] => writes().filter((l) => !l.startsWith("api repos/"));

test("design --design posts the marker, the fingerprint of the issue's title and body, the design and an empty Design review section when it has none, then rewrites that one comment in place, and stops closed with nothing written", () => {
  setup();
  const designMd = file("design.md", `# Design: retry\n\nRetry failed jobs.\n\n${FILES}`);
  const lookup =
    'api repos/{owner}/{repo}/issues/9/comments --paginate --jq .[] | select(.body | startswith("**[workflow]** Design")) | {id, body}';
  assert.deepEqual(printed(issue("design", "9", "--design", designMd)), {
    status: "ok",
    action: "created",
  });
  assert.deepEqual(ghLog(), [
    "issue view 9 --json state,title,body",
    lookup,
    "issue comment 9 --body-file -",
  ]);
  assert.deepEqual(writesNoRead(), ["issue comment 9 --body-file -"]);
  assert.equal(
    read(join(fake, "posted-9")),
    `${DESIGN_HEAD}${read(designMd)}\n## Design review\n\nNone.\n`,
  );
  writeFileSync(
    join(fake, "comments"),
    `${JSON.stringify({ id: 11, body: "**[deps]** Dependencies\n" })}\n${JSON.stringify({ id: 21, body: "**[workflow]** Design\n\n# Design: retry\n" })}\n`,
  );
  clearLog();
  const reviewed = file(
    "reviewed.md",
    `# Design: retry\n\n${FILES}\n## Design review\n\n- DR1 taken (plugins/a.ts, tests/): t: u — r\n- DR2 rejected (b.ts): t — r (why)\n`,
  );
  assert.deepEqual(printed(issue("design", "9", "--design", reviewed)), {
    status: "ok",
    action: "updated",
  });
  assert.deepEqual(writesNoRead(), [
    "api -X PATCH repos/{owner}/{repo}/issues/comments/21 -F body=@-",
  ]);
  assert.equal(read(join(fake, "patched")), `${DESIGN_HEAD}${read(reviewed)}`);
  rmSync(join(fake, "comments"));
  clearLog();
  for (const fence of [
    "```markdown\n## Design review\n\nNone.\n```",
    "~~~\n## Design review\n\nNone.\n~~~",
    "````\n```\n## Design review\n\n- not an answer\n```\n````",
    "  ~~~~\n## Design review\n~~~\n- not an answer\n  ~~~~~",
  ]) {
    const fenced = file(
      "fenced.md",
      `# Design: retry\n\n${FILES}\n## Notes\n\nThe comment reads:\n\n${fence}\n`,
    );
    assert.deepEqual(
      printed(issue("design", "9", "--design", fenced)),
      {
        status: "ok",
        action: "created",
      },
      fence,
    );
    assert.equal(
      read(join(fake, "posted-9")),
      `${DESIGN_HEAD}${read(fenced)}\n## Design review\n\nNone.\n`,
      fence,
    );
  }
  clearLog();
  assert.equal(printed(issue("design", "5", "--design", designMd))["reason"], "closed");
  assert.deepEqual(writes(), []);
  assert.equal(issue("design", "9").code, 1);
  assert.deepEqual(writes(), []);
});

test("design --design rewrites in place a design comment that holds an unescaped U+0085", () => {
  setup();
  const comments = `${JSON.stringify({ id: 21, body: "**[workflow]** Design\n\nRetry\u0085failed jobs.\n" })}\n`;
  assert.ok(comments.includes("\u0085"));
  writeFileSync(join(fake, "comments"), comments);
  const designMd = file("design.md", `# Design: retry\n\n${FILES}\n## Design review\n\nNone.\n`);
  assert.deepEqual(printed(issue("design", "9", "--design", designMd)), {
    status: "ok",
    action: "updated",
  });
  assert.deepEqual(writesNoRead(), [
    "api -X PATCH repos/{owner}/{repo}/issues/comments/21 -F body=@-",
  ]);
  assert.equal(read(join(fake, "patched")), `${DESIGN_HEAD}${read(designMd)}`);
});

test("design --design stops malformed with the lines of a bad Design review section, writing nothing", () => {
  setup();
  const pathless = "- DR2 rejected: the title — the reason";
  const cases: readonly (readonly [string, readonly string[]])[] = [
    [
      `# Design: retry\n\n${FILES}\n## Design review\n\n- DR1 taken (a.ts): t — r\n${pathless}\n`,
      [pathless],
    ],
    [`# Design: retry\n\n${FILES}\n## Design review\n`, ["## Design review"]],
  ];
  for (const [text, want] of cases) {
    const body = file("malformed.md", text);
    clearLog();
    const out = printed(issue("design", "9", "--design", body));
    assert.deepEqual([out["status"], out["reason"], out["lines"]], ["stop", "malformed", want]);
    assert.match(
      String(out["message"]),
      /- DR<k> taken\|rejected \(<path>, <path>\): <title> — <reason>/u,
    );
    assert.deepEqual(ghLog(), []);
  }
});

test("design --design stops malformed with the lines of a Files section that is missing, empty, fenced or names no part, writing nothing, and posts once it is written", () => {
  setup();
  const answers = "\n## Design review\n\nNone.\n";
  const answerless = "- DR1 taken: t — r";
  const cases: readonly (readonly [string, readonly string[]])[] = [
    ["# Design: retry\n", ["## Files"]],
    [`# Design: retry\n${answers}`, ["## Files"]],
    [`# Design: retry\n\n## Files\n${answers}`, ["## Files"]],
    [`# Design: retry\n\n\`\`\`markdown\n${FILES}\`\`\`\n${answers}`, ["## Files"]],
    [
      `# Design: retry\n\n${FILES}- \`src/a.ts\`\n\n2 files in all\n${answers}`,
      ["- `src/a.ts`", "2 files in all"],
    ],
    [
      `# Design: retry\n\n${FILES}- \`src/a.ts\`\n\n## Design review\n\n${answerless}\n`,
      ["- `src/a.ts`", answerless],
    ],
  ];
  for (const [text, want] of cases) {
    const out = printed(issue("design", "9", "--design", file("fileless.md", text)));
    assert.deepEqual([out["status"], out["reason"], out["lines"]], ["stop", "malformed", want]);
    const message = String(out["message"]);
    assert.ok(
      message.includes("each line under ## Files is - `<path>`: append|section <name>|wide"),
      message,
    );
    assert.equal(
      message.includes("each line under ## Design review is"),
      want.includes(answerless),
      message,
    );
    assert.deepEqual(ghLog(), []);
  }
  const written = file("fileless.md", `# Design: retry\n\n${FILES}${answers}`);
  assert.equal(printed(issue("design", "9", "--design", written))["action"], "created");
  assert.equal(read(join(fake, "posted-9")), `${DESIGN_HEAD}${read(written)}`);
});

test("usage errors exit 1 and write nothing", () => {
  setup();
  const planned = ["planned", "--title", "T"];
  for (const args of [
    [],
    ["frob", "2"],
    [...planned, "--body", join(tmp, "missing.md")],
    [...planned, "--blocked-by", "2,x", "--body", plannedMd],
    [...planned, "--roadmap", "docs/roadmap.md", "--body", plannedMd],
    [...planned, "--bogus", "x", "--body", plannedMd],
    ["planned", "--body", plannedMd],
  ]) {
    const result = issue(...args);
    assert.equal(result.code, 1, args.join(" "));
    assert.equal(result.stdout, "", args.join(" "));
    const err = result.stderr.split("\n").filter((l) => l !== "");
    assert.match(
      err[0] ?? "",
      args[0] === "planned" ? /^usage: issue\.sh planned / : /^usage: issue\.sh take /,
      args.join(" "),
    );
    assert.match(err.at(-1) ?? "", /^issue: /, args.join(" "));
  }
  assert.deepEqual(ghLog(), []);
});

test("stopped posts the marker, an empty line and the file, prints the comment's URL and writes nothing else, and exits 1 with gh's message when the post fails", () => {
  setup();
  const text = "### Which store?\n\n- Redis (recommended)\n- どちらでも\n";
  const path = join(tmp, "stopped.md");
  writeFileSync(path, text);
  assert.deepEqual(printed(issue("stopped", "5", path)), {
    status: "ok",
    number: 5,
    url: "https://github.com/o/r/issues/5#issuecomment-1",
  });
  assert.equal(read(join(fake, "posted-5")), `**[stopped]**\n\n${text}`);
  assert.deepEqual(ghLog(), ["issue comment 5 --body-file -"]);
  writeFileSync(join(fake, "comment-fail"), "");
  const failed = issue("stopped", "5", path);
  rmSync(join(fake, "comment-fail"));
  assert.deepEqual([failed.code, failed.stdout], [1, ""]);
  assert.match(failed.stderr, /^issue: gh issue comment 5 --body-file - failed: HTTP 502$/mu);
  clearLog();
  for (const args of [
    ["stopped", "5"],
    ["stopped", "5", join(tmp, "none.md")],
  ]) {
    assert.equal(issue(...args).code, 1, args.join(" "));
  }
  assert.deepEqual(ghLog(), []);
});

test("issue.sh --help exits 0 and gives the output of each write, each stop and the order of the checks", () => {
  for (const flag of ["--help", "-h"]) {
    const result = spawnSync("bash", [script, flag], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const help = result.stdout;
    for (const shown of [
      'take                     "number","url","driven"',
      'open, planned            "number","url"',
      'design                   "action"',
      'cut                      "issues":[{"id","number","url"}...]',
      'nothing-left             "number","url"',
      'stopped                  "number","url"',
      "closed        ",
      'malformed     "lines"',
      'lint          "reasons":[{"code","fix"}...]',
      "other-repo    ",
      "not-an-issue  ",
      'assigned      "login","assignees","self"',
      "not-driven    ",
      "ask           ",
      "not-parallel  ",
      "planned       ",
      'cut-before    "issues"',
      'halfway       "filed":[{"id","number","url"}...],"error"',
      "not-cut       ",
      'blocked       "issues"',
      "Checks, all before the first write:",
    ]) {
      assert.ok(help.includes(shown), shown);
    }
  }
});
