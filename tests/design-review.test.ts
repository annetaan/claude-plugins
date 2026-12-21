import { test } from "node:test";
import assert from "node:assert/strict";
import {
  designComment,
  designFilesOf,
  readDesignFiles,
  readDesignReview,
} from "../plugins/annetaan/scripts/pure/design-review.ts";

const comment = (...section: readonly string[]): string =>
  [
    "**[workflow]** Design",
    "",
    "# Design",
    "",
    "body",
    "",
    "## Design review",
    "",
    ...section,
    "",
  ].join("\n");

test("readDesignReview reads answers with one and several paths", () => {
  assert.deepEqual(
    readDesignReview(
      comment(
        "- DR1 taken (plugins/a.ts): the title — the reason",
        "- DR2 rejected (plugins/b.ts, tests/): another — because (it is)",
      ),
    ),
    {
      section: true,
      answers: [
        { finding: 1, verdict: "taken", paths: ["plugins/a.ts"] },
        { finding: 2, verdict: "rejected", paths: ["plugins/b.ts", "tests/"] },
      ],
      malformed: [],
    },
  );
});

test("readDesignReview reads a title holding a colon", () => {
  const read = readDesignReview(comment("- DR3 taken (a.ts): title: with a colon — reason"));
  assert.deepEqual(read, {
    section: true,
    answers: [{ finding: 3, verdict: "taken", paths: ["a.ts"] }],
    malformed: [],
  });
});

test("readDesignReview reads None. as no answers", () => {
  assert.deepEqual(readDesignReview(comment("None.")), {
    section: true,
    answers: [],
    malformed: [],
  });
});

test("readDesignReview gives section false without the heading", () => {
  assert.deepEqual(readDesignReview("**[workflow]** Design\n\n# Design\n\nbody\n"), {
    section: false,
  });
});

test("readDesignReview lists lines that are not answers as malformed", () => {
  const empty = "- DR1 taken (): the title — the reason";
  const pathless = "- DR2 rejected: the title — the reason";
  const ticked = "- DR3 taken (`a.ts`): the title — the reason";
  const read = readDesignReview(comment(empty, pathless, ticked, "- DR4 taken (a.ts): fine — ok"));
  assert.deepEqual(read, {
    section: true,
    answers: [{ finding: 4, verdict: "taken", paths: ["a.ts"] }],
    malformed: [empty, pathless, ticked],
  });
});

test("readDesignReview refuses None. beside an answer, and an empty section", () => {
  assert.deepEqual(readDesignReview(comment("None.", "- DR1 taken (a.ts): t — r")), {
    section: true,
    answers: [{ finding: 1, verdict: "taken", paths: ["a.ts"] }],
    malformed: ["None."],
  });
  assert.deepEqual(readDesignReview(comment()), {
    section: true,
    answers: [],
    malformed: ["## Design review"],
  });
});

test("readDesignReview refuses a repeated DR<k>", () => {
  const again = "- DR1 rejected (b.ts): t — r";
  assert.deepEqual(readDesignReview(comment("- DR1 taken (a.ts): t — r", again)), {
    section: true,
    answers: [{ finding: 1, verdict: "taken", paths: ["a.ts"] }],
    malformed: [again],
  });
});

test("readDesignReview reads the last of two headings, up to the next heading", () => {
  const text = [
    "## Design review",
    "",
    "- DR1 taken (old.ts): t — r",
    "",
    "## Design review",
    "",
    "- DR1 rejected (new.ts): t — r",
    "",
    "## Afterwards",
    "",
    "not an answer",
    "",
  ].join("\n");
  assert.deepEqual(readDesignReview(text), {
    section: true,
    answers: [{ finding: 1, verdict: "rejected", paths: ["new.ts"] }],
    malformed: [],
  });
});

const FINGERPRINT = "a".repeat(64);

const designWith = (...files: readonly string[]): string =>
  ["# Design", "", "## Files", "", ...files, "", "## Design review", "", "None.", ""].join("\n");

const GOOD = ["- `src/a.ts`: append", "- `src/a.ts`: section One of", "", "- `src/`: wide"];

test("designFilesOf gives the touches of a comment posted for the same text, also with CRLF", () => {
  const posted = designComment(designWith(...GOOD), FINGERPRINT);
  assert.equal(posted.split("\n")[2], `Issue text: ${FINGERPRINT}`);
  for (const text of [posted, posted.replaceAll("\n", "\r\n")]) {
    assert.deepEqual(designFilesOf(text, FINGERPRINT), [
      { path: "src/a.ts", kind: "append" },
      { path: "src/a.ts", kind: "section", section: "One of" },
      { path: "src/", kind: "wide" },
    ]);
  }
});

test("designFilesOf gives null for another text, no Issue text: line above the design, no Files, and a line that is no scoped touch", () => {
  const good = designWith(...GOOD);
  const cases: readonly (readonly [string, string])[] = [
    ["another fingerprint", designComment(good, "b".repeat(64))],
    ["no Issue text: line", `**[workflow]** Design\n\n${good}`],
    [
      "an Issue text: line of the design's own",
      `**[workflow]** Design\n\n# Design\n\nIssue text: ${FINGERPRINT}\n\n${good}`,
    ],
    ["no Files", designComment("# Design\n", FINGERPRINT)],
    ["no scope", designComment(designWith(...GOOD, "- `src/b.ts`"), FINGERPRINT)],
    ["prose", designComment(designWith(...GOOD, "2 files"), FINGERPRINT)],
    ["empty", ""],
  ];
  for (const [name, text] of cases) {
    assert.equal(designFilesOf(text, FINGERPRINT), null, name);
  }
});

test("readDesignFiles reads the last Files heading outside a code fence, up to the next heading, and lists the lines that are no scoped touch", () => {
  const text = [
    "## Files",
    "",
    "- `old.ts`: wide",
    "",
    "## Files",
    "",
    "- `new.ts`: wide",
    "- `new.ts`: section  ",
    "- new.ts: wide",
    "- `new.ts`: unknown",
    "",
    "# Afterwards",
    "",
    "```markdown",
    "## Files",
    "",
    "- `fenced.ts`: wide",
    "```",
    "",
  ].join("\n");
  assert.deepEqual(readDesignFiles(text), {
    files: [{ path: "new.ts", kind: "wide" }],
    malformed: ["- `new.ts`: section  ", "- new.ts: wide", "- `new.ts`: unknown"],
  });
  assert.deepEqual(readDesignFiles("# Design\n").malformed, ["## Files"]);
});
