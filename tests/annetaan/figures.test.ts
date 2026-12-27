import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import {
  holdsMermaid,
  leftUnuploaded,
  MAX_BODY_LENGTH,
  missingIn,
  showsTheSame,
  withFigures,
  withinLimit,
  withMissingBlocks,
  type Figure,
} from "../../plugins/annetaan/scripts/pure/figures.ts";

const HTML = "<p>前 --> 後</p><!-- a --!> b -->\n";

const figure = (name: string, why: string | null = null): Figure => ({
  name,
  alt: `The ${name}`,
  html: HTML,
  why,
});

const COMMENT = /<!-- annetaan-figure 1 ([a-z0-9-]+) gzip\+base64\n(.*)\n-->/u;

const block = (name: string): string =>
  withFigures([`![The ${name}](./figures/${name}.html)`], [figure(name, "no")]).join("\n");

test("a missing figure is a visible line with its alt text and a comment that decodes to the HTML", () => {
  const text = block("place");
  assert.ok(text.startsWith("> **Figure missing:** The place\n\n<!-- annetaan-figure 1 place "));
  const [comment = "", name, encoded = ""] = COMMENT.exec(text) ?? [];
  assert.equal(name, "place");
  assert.deepEqual(gunzipSync(Buffer.from(encoded, "base64")), Buffer.from(HTML));
  assert.match(encoded, /^[A-Za-z0-9+/=]+$/u);
  assert.equal(comment.indexOf("-->"), comment.length - 3);
  assert.ok(text.endsWith(comment));
});

test("withFigures turns each figure line outside a fence into its picture or its missing block", () => {
  const lines = [
    "a",
    "![The one](./figures/one.html)",
    "```",
    "![The one](./figures/one.html)",
    "```",
  ];
  assert.deepEqual(withFigures(lines, [figure("one")]), [
    "a",
    "![The one](./figures/one.png)",
    ...lines.slice(2),
  ]);
});

test("a body over 65,000 characters loses every hidden comment and keeps every visible line, and one at 65,000 keeps them", () => {
  const blocks = `${block("one")}\n\ntext\n\n${block("two")}\n`;
  const fits = blocks + "x".repeat(MAX_BODY_LENGTH - blocks.length);
  assert.equal(fits.length, 65_000);
  assert.equal(withinLimit(fits), fits);
  const over = withinLimit(`${fits}x`);
  assert.equal(
    over,
    `> **Figure missing:** The one\n\ntext\n\n> **Figure missing:** The two\n${"x".repeat(MAX_BODY_LENGTH - blocks.length + 1)}`,
  );
  const figures = [figure("one", "no browser"), figure("two", "no browser"), figure("three")];
  assert.deepEqual(missingIn(figures, fits), [
    { figure: "The one", why: "no browser" },
    { figure: "The two", why: "no browser" },
  ]);
  const why = "no browser, and its HTML was left out because the body would be too long for GitHub";
  assert.deepEqual(missingIn(figures, over), [
    { figure: "The one", why },
    { figure: "The two", why },
  ]);
});

test("leftUnuploaded names the pictures a body still points at on disk, and withMissingBlocks replaces them", () => {
  const body =
    "![The one](https://github.com/user-attachments/assets/1)\n\n![The two](./figures/two.png)\n";
  const figures = [figure("one"), figure("two")];
  const left = leftUnuploaded(body, figures);
  assert.deepEqual(
    left.map(({ name }) => name),
    ["two"],
  );
  assert.equal(
    withMissingBlocks(body, left),
    `![The one](https://github.com/user-attachments/assets/1)\n\n${block("two")}\n`,
  );
});

test("showsTheSame leaves the target of an uploaded image out, and nothing else", () => {
  const written = "a\n![The one](./figures/one.png)\n";
  const uploaded = "a\n![The one](https://github.com/user-attachments/assets/1)\n";
  assert.equal(showsTheSame(written, uploaded), true);
  assert.equal(showsTheSame(written, uploaded.replace("The one", "Another")), false);
  assert.equal(showsTheSame(written, `${uploaded}b`), false);
  assert.equal(showsTheSame(written, written), false);
});

test("holdsMermaid finds a fence that opens with mermaid, and no line inside another fence", () => {
  assert.equal(holdsMermaid(["a", "```mermaid", "graph", "```"]), true);
  assert.equal(holdsMermaid(["```", "b", "```", "~~~ Mermaid", "~~~"]), true);
  assert.equal(holdsMermaid(["````text", "```mermaid", "```", "````"]), false);
  assert.equal(holdsMermaid(["mermaid"]), false);
});
