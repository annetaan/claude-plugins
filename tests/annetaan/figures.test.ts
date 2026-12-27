import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  holdsMermaid,
  htmlOf,
  leftUnuploaded,
  MAX_BODY_LENGTH,
  MAX_FIGURE_BYTES,
  missingBlocksIn,
  missingIn,
  showsPicture,
  showsTheSame,
  withFigures,
  withinLimit,
  withMissingBlocks,
  withNumber,
  withPicture,
  type Figure,
  type MissingBlock,
} from "../../plugins/annetaan/scripts/pure/figures.ts";

const HTML = "<p>前 --> 後</p><!-- a --!> b -->\n";

const figure = (name: string, why: string | null = null): Figure => ({
  name,
  alt: `The ${name}`,
  html: HTML,
  why,
});

const COMMENT = /<!-- annetaan-figure 1 ([a-z0-9-]+) gzip\+base64\n(.*)\n-->/u;

const block = (name: string, number: number | null = 12): string =>
  withFigures([`![The ${name}](./figures/${name}.html)`], [figure(name, "no")], number).join("\n");

const quote = (name: string, said: string): string =>
  `> **Figure missing:** The ${name}\n> To add it, run \`${said}\` on a machine with Google Chrome or Chromium.`;

test("a missing figure is a visible quote with its alt text and the command that adds it, and a comment that decodes to the HTML", () => {
  const text = block("place");
  const visible = quote("place", "/annetaan:explain-decision add-image #12");
  assert.ok(text.startsWith(`${visible}\n\n<!-- annetaan-figure 1 place `), text);
  const unnumbered = quote("place", "/annetaan:explain-decision add-image");
  assert.ok(block("place", null).startsWith(`${unnumbered}\n\n<!-- annetaan-figure 1 place `));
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
  assert.deepEqual(withFigures(lines, [figure("one")], 12), [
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
  assert.ok(!over.includes("add-image"));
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
    withMissingBlocks(body, left, 12),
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

test("withNumber puts the number into each block written without one, and changes nothing else", () => {
  const figures = [figure("one", "no"), figure("two", "no"), figure("three")];
  const body = `a\n\n${block("one", null)}\n\n${block("two", null)}\n\nb\n`;
  const numbered = `a\n\n${block("one", 41)}\n\n${block("two", 41)}\n\nb\n`;
  assert.equal(withNumber(body, figures, 41), numbered);
  assert.equal(withNumber(numbered, figures, 42), numbered);
});

const blockOf = (body: string): MissingBlock => {
  const [found, ...others] = missingBlocksIn(body);
  assert.ok(found !== undefined && others.length === 0, body);
  return found;
};

const oneLine = (name: string): string => block(name).replace(/\n> To add it[^\n]*/u, "");

const CRLF = (text: string): string => text.replaceAll("\n", "\r\n");

test("missingBlocksIn and htmlOf give back what withFigures wrote, in order, with either quote and either line end", () => {
  assert.equal(oneLine("two").split("\n")[1], "");
  const body = `> a quote\n\n${block("one")}\n\ntext\n\n${oneLine("two")}\n\nend\n`;
  for (const text of [body, CRLF(body)]) {
    const found = missingBlocksIn(text);
    assert.deepEqual(
      found.map((one) => [one.name, one.alt, htmlOf(one)]),
      [
        ["one", "The one", HTML],
        ["two", "The two", HTML],
      ],
    );
  }
  assert.deepEqual(missingBlocksIn("no block\n"), []);
});

test("a block inside a code fence is none, and a comment whose quote is gone takes the name as its alt text", () => {
  for (const fence of ["```", "~~~~"]) {
    const fenced = `${fence}text\n${block("one")}\n${fence}\n`;
    assert.deepEqual(missingBlocksIn(fenced), []);
    assert.deepEqual(missingBlocksIn(CRLF(fenced)), []);
    assert.equal(blockOf(`${fenced}\n${block("two")}`).name, "two");
  }
  const comment = block("one").split("\n").slice(3).join("\n");
  const body = `> another quote\n\n${comment}\nend`;
  assert.equal(blockOf(body).alt, "one");
  assert.equal(
    withPicture(body, blockOf(body)),
    "> another quote\n\n![one](./figures/one.png)\nend",
  );
});

test("htmlOf takes 8,000 bytes, and is null for more, for nothing and for data that is not gzip in base64", () => {
  const packed = (html: string): MissingBlock => ({
    name: "one",
    alt: "The one",
    encoded: gzipSync(html).toString("base64"),
  });
  const fits = "x".repeat(MAX_FIGURE_BYTES);
  assert.equal(fits.length, 8000);
  assert.equal(htmlOf(packed(fits)), fits);
  assert.equal(htmlOf(packed(`${fits}x`)), null);
  assert.equal(htmlOf(packed("")), null);
  const { encoded } = packed(HTML);
  for (const broken of ["", "not base64 !", encoded.slice(0, -12), HTML]) {
    assert.equal(htmlOf({ name: "one", alt: "The one", encoded: broken }), null, broken);
  }
});

test("withPicture replaces that one block, keeps every other character, and is null once the block is gone", () => {
  const before = "a  \r\n\r\n> q\n\n";
  const after = `\r\n\n${block("two")}\n\nz\t`;
  for (const text of [block("one"), CRLF(block("one")), oneLine("one")]) {
    const body = `${before}${text}${after}`;
    const [one] = missingBlocksIn(body);
    assert.ok(one !== undefined);
    const filled = `${before}![The one](./figures/one.png)${after}`;
    assert.equal(withPicture(body, one), filled);
    assert.equal(withPicture(filled, one), null);
    assert.equal(withPicture(body, { ...one, encoded: "AAAA" }), null);
    assert.equal(showsPicture(body, one), false);
    assert.equal(showsPicture(filled, one), false);
    const uploaded = filled.replace(
      "./figures/one.png",
      "https://github.com/user-attachments/assets/1",
    );
    assert.equal(showsPicture(uploaded, one), true);
  }
});
