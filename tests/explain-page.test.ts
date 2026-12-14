import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { measurePage } from "../plugins/annetaan/skills/explain-decisions/scripts/chrome.ts";
import {
  FIRST_SIZE,
  fits,
  framedPage,
  isWholeDom,
  isWholeImage,
  sizeOf,
  type Size,
} from "../plugins/annetaan/skills/explain-decisions/scripts/pure/page.ts";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const noChrome = existsSync(CHROME) ? false : "no Google Chrome on this machine";

const tmp = mkdtempSync(join(tmpdir(), "explain-page-"));
after(() => {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const measured = (html: string, window: Size): Size | null =>
  measurePage({ program: CHROME, dir: tmp, html, window });

const drawnAt = (css: string, body: string): Size | null => {
  const html = `<!DOCTYPE html><style>*{margin:0}${css}</style><body>${body}`;
  const size = measured(html, FIRST_SIZE);
  const again = size === null ? null : measured(html, size);
  if (size !== null && again !== null) {
    assert.ok(fits(again, size), `${css} grows with the window`);
  }
  return again === null ? null : size;
};

const BLOCKS =
  '<div style="height:600px">one</div><div style="height:600px">two</div><div style="height:100px">end</div>';
const IN_BOXES = `<div class="a"><div class="b">${BLOCKS}</div></div>`;
const WHOLE: Size = { width: 480, height: 1300 };

test("a page that hides nothing is measured whole", { skip: noChrome }, () => {
  for (const css of [
    "",
    "html,body{height:100%}",
    "body{height:100vh;overflow:hidden}",
    "body{min-height:100vh}",
    ".a{overflow:hidden;border-radius:16px}",
    "*{transition:all 1s}",
    ".a{position:absolute;top:0;width:100%}",
  ]) {
    assert.deepEqual(drawnAt(css, IN_BOXES), WHOLE, css);
  }
  for (const extra of [
    '<div style="position:absolute;top:-30px;left:-30px;width:90px;height:90px"></div>',
    '<span style="position:absolute;top:0;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">read aloud</span>',
    '<p style="position:absolute;top:0;font-size:48px;line-height:1;height:48px;overflow:hidden">\u{1f501}</p>',
    '<div style="display:contents"><p style="position:absolute;top:50px"><span style="display:contents">no box of its own</span></p></div>',
    '<p style="position:absolute;top:99px;transform:rotate(-90deg);background:#fd0">turned</p>',
    '<p style="position:absolute;top:0;color:transparent;background:linear-gradient(red,blue);-webkit-background-clip:text">gradient</p>',
    '<p class="c" style="position:absolute;top:60px;width:99px"><b style="position:relative">over its ground</b></p><style>.c::before{content:"";position:absolute;inset:0;background:#eee}</style>',
    '<ul style="position:absolute;top:150px;list-style:none"><li class="d">a dot beside it</li></ul><style>.d{position:relative;padding-left:20px}.d::before{content:"";position:absolute;left:0;top:4px;width:9px;height:9px;background:#e33}</style>',
    '<svg style="position:absolute;top:100px" width="300" height="99"><defs><marker id="m"><path d="M0 0L9 3"/></marker></defs><rect width="99" height="40" fill="#fff"/><path d="M0 20h90" stroke="red" fill="none" marker-end="url(#m)"/><text x="9" y="25" font-size="16">label</text><foreignObject x="120" width="160" height="60"><div>a label that fits</div></foreignObject></svg>',
  ]) {
    assert.deepEqual(drawnAt("", `${IN_BOXES}${extra}`), WHOLE, extra);
  }
});

test("a page with a box that scrolls or clips its content has no size", { skip: noChrome }, () => {
  for (const css of [
    ".a{height:100vh;overflow-y:auto}",
    ".a{height:300px;overflow:hidden}",
    ".a{height:300px;overflow:clip}",
    ".a{max-height:0;overflow:hidden}",
    ".a{height:400px;display:flex;flex-direction:column}.b{flex:1;overflow:auto}",
    ".a{height:300px;contain:strict}",
    ".a{clip-path:inset(0 0 900px 0)}",
    ".a{position:absolute;clip:rect(0,480px,300px,0)}",
    ".a{position:fixed;inset:0}",
    ".b{content-visibility:auto}",
    ".a{content-visibility:hidden}",
    "html{overflow:hidden}body{height:300px;overflow:hidden}",
  ]) {
    assert.equal(drawnAt(css, IN_BOXES), null, css);
  }
});

test(
  "a page with text or a picture that the image would not show has no size",
  { skip: noChrome },
  () => {
    const bodies: readonly string[] = [
      '<p style="margin-top:-100px">gone</p>',
      '<p style="margin-left:-60px">half of this line</p>',
      '<div style="overflow:hidden;padding:20px"><p style="margin-left:-40px">cut on the left</p></div>',
      `<p style="overflow:hidden;white-space:nowrap">${"word ".repeat(60)}</p>`,
      '<p style="display:none">gone</p>',
      '<p style="opacity:0">gone</p>',
      "<details><summary>more</summary>gone</details>",
      '<svg width="200" height="100"><text x="10" y="400">low</text></svg>',
      '<svg width="200" height="100"><rect y="50" width="90" height="90"/></svg>',
      '<input value="a field">',
      '<iframe srcdoc="<p>inside"></iframe>',
      '<svg width="200" height="100"><foreignObject width="90" height="20"><div>a label with its second half cut</div></foreignObject></svg>',
      '<svg width="200" height="100"><symbol id="s" viewBox="0 0 9 9"><circle r="9"/></symbol><use href="#s"/></svg>',
      '<svg width="200" height="100"><path id="p" d="M0 20h30"/><text><textPath href="#p">longer than its path</textPath></text></svg>',
      '<svg width="200" height="100"><g style="display:none"><rect width="9" height="9"/></g></svg>',
      '<svg width="200" height="100"><g opacity="0"><rect width="9" height="9"/></g></svg>',
      '<svg width="200" height="100"><text y="20" fill="none">gone</text></svg>',
      '<svg width="200" height="100"><text y="20">gone</text><rect width="99" height="50" fill="#eee"/></svg>',
      '<img alt="lost" src="https://example.invalid/a.png">',
      "<canvas>fallback</canvas>",
      "<video>fallback</video>",
      "<div popover>gone</div>",
      "<div hidden>gone</div>",
      '<div><template shadowrootmode="open"><p>in a shadow</p></template></div>',
      '<p style="font-size:0">gone</p>',
      '<p style="visibility:hidden">gone</p>',
      '<p style="color:transparent">gone</p>',
      '<p style="color:#fff">white on white</p>',
      '<p style="background:#222;color:#222">dark on dark</p>',
      '<p style="filter:opacity(0)">gone</p>',
      '<p style="filter:blur(9px)">blurred</p>',
      '<p style="transform:scale(0)">gone</p>',
      '<p style="transform:rotateY(180deg);backface-visibility:hidden">the back of a card</p>',
      '<p style="-webkit-text-security:disc">dots</p>',
      '<p style="mask-image:linear-gradient(#000,transparent)">fades</p>',
      '<p style="display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1">one line</p>',
      '<p style="text-indent:-9999px">gone</p>',
      '<div style="height:20px">one<br>two</div><div style="position:relative;background:#eee">over the second line</div>',
      '<p>covered</p><div style="position:absolute;inset:0;pointer-events:none;background:#eee"></div>',
      '<p class="c">covered</p><style>.c{position:relative}.c::after{content:"";position:absolute;inset:0;background:#eee}</style>',
    ];
    const drawn = bodies.filter((body) => drawnAt("", body) !== null);
    assert.deepEqual(drawn, []);
  },
);

test("a page that moves or is built by a script has no size", { skip: noChrome }, () => {
  for (const body of [
    "<style>@keyframes k{to{height:900px}}p{animation:k 1s}</style><p>grows</p>",
    '<style>@keyframes k{to{top:9px}}p::before{content:"x";animation:k 1s 5s}</style><p>later</p>',
    '<svg width="90" height="90"><rect width="9" height="9"><animate attributeName="y" to="9" dur="1s"/></rect></svg>',
    "<script>document.body.append('late')</script>",
  ]) {
    assert.equal(drawnAt("", body), null, body);
  }
});

test("sizeOf reads the measured title and refuses what no image can hold", () => {
  const dom = (title: string) => `<html><head><title>${title}</title></head></html>`;
  assert.deepEqual(sizeOf(dom("480x1338")), { width: 480, height: 1338 });
  for (const title of ["480x8001", "8001x480", "480x0", "How runs start", ""]) {
    assert.equal(sizeOf(dom(title)), null, title);
  }
});

test("a drawn size fits when the page measured in it is no larger", () => {
  const drawn = { width: 480, height: 900 };
  assert.equal(fits(drawn, drawn), true);
  assert.equal(fits({ width: 480, height: 901 }, drawn), false);
  assert.equal(fits({ width: 481, height: 900 }, drawn), false);
});

test("framedPage frames the page as it was written, with no script of its own running", () => {
  const framed = framedPage('<style>.a{height:100vh}</style><p class="x">a & b', {
    width: 480,
    height: 900,
  });
  assert.ok(framed.includes('sandbox="allow-same-origin" width="480" height="900"'));
  assert.ok(
    framed.includes('srcdoc="<style>.a{height:100vh}</style><p class=&quot;x&quot;>a &amp; b"'),
  );
});

test("a printed page is whole with its title and its end", () => {
  const dom = "<html><head><title>0x0</title></head><body></body></html>\n";
  assert.equal(isWholeDom(dom), true);
  for (const cut of ["", dom.slice(0, -3), dom.slice(0, 30), dom.replace("0x0", "")]) {
    assert.equal(isWholeDom(cut), false, cut);
  }
});

test("an image is whole with its size and its end", () => {
  const png =
    "89504e470d0a1a0a0000000d49484452000003c00000070808020000000000000000000000000049454e44ae426082";
  const drawn = { width: 480, height: 900 };
  assert.equal(isWholeImage(png, drawn), true);
  assert.equal(isWholeImage(png, { width: 480, height: 901 }), false);
  for (const cut of ["", png.slice(0, -2), png.slice(0, 40), png.slice(16)]) {
    assert.equal(isWholeImage(cut, drawn), false, cut);
  }
});
