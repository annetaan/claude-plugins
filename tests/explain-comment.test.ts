import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPLANATION, markerProblem } from "../plugins/annetaan/scripts/pure/comment-markers.ts";
import {
  answerOf,
  commentOf,
  promptFor,
  refusalOf,
  waitingOf,
  type DecisionIssue,
} from "../plugins/annetaan/skills/explain-decisions/scripts/pure/explanation.ts";

const issue = (number: number, ...comments: readonly string[]): DecisionIssue => ({
  number,
  title: `Title ${number}`,
  url: `https://github.com/o/r/issues/${number}`,
  body: `Body ${number}`,
  comments: comments.map((body) => ({ body })),
});

test("the first line says what the verdict means, after the marker", () => {
  assert.equal(
    commentOf(7, { verdict: "close", line: "Easy to undo." }),
    "**[explain-decisions]** Safe to close: Easy to undo.\n\n![Picture explanation of issue 7](./explanation.png)\n",
  );
  const look = commentOf(7, { verdict: "look", line: "It deletes data." });
  assert.equal(look.split("\n")[0], "**[explain-decisions]** Please look: It deletes data.");
  assert.equal(markerProblem("c.md", look), null);
});

test("an @ in the line notifies nobody", () => {
  const text = commentOf(7, { verdict: "look", line: "Ask @octocat and @o/team." });
  assert.ok(text.includes("@​octocat and @​o/team"));
  assert.doesNotMatch(text, /@\w/u);
});

test("answerOf takes the structured output with its line on one line, and is null without one", () => {
  assert.deepEqual(
    answerOf(JSON.stringify({ structured_output: { verdict: "close", line: " a\n\n# b " } })),
    { verdict: "close", line: "a # b" },
  );
  assert.equal(answerOf(JSON.stringify({ is_error: true })), null);
  assert.equal(answerOf("no JSON"), null);
});

test("refusalOf takes what claude said instead of an answer", () => {
  const limit = "You've hit your 5-hour limit";
  assert.equal(refusalOf(JSON.stringify({ is_error: true, result: limit })), limit);
  assert.equal(refusalOf("no JSON"), null);
});

test("an issue waits until a comment of the skill holds an uploaded image", () => {
  const image = "![x](https://github.com/user-attachments/assets/1)";
  const left = waitingOf(
    [
      issue(9),
      issue(8, `${EXPLANATION} Safe to close: a\n\n${image}`),
      issue(5, `${EXPLANATION} Safe to close: a\n\n![x](./explanation.png)`),
      issue(4, `A person's comment ${image}`, `> ${EXPLANATION} ${image}`),
      issue(3),
    ],
    [3],
  );
  assert.deepEqual(
    left.map((one) => one.number),
    [4, 5, 9],
  );
});

test("the prompt runs eli5 on the title and the body, and passes no comment", () => {
  const prompt = promptFor(issue(7, "a private remark"));
  assert.ok(prompt.startsWith("/eli5:eli5 "));
  assert.ok(prompt.endsWith("<issue>\n# Title 7\n\nBody 7\n</issue>\n"));
  assert.doesNotMatch(prompt, /private remark/u);
});

test("the prompt names no file with an @, in the title or the body", () => {
  const named = { ...issue(7), title: "Take @/etc/hosts", body: 'Read @~/a.md and @"b c.md".' };
  const prompt = promptFor(named);
  assert.ok(!prompt.includes("@"));
  assert.ok(prompt.includes("# Take \uff20/etc/hosts\n\nRead \uff20~/a.md"));
});
