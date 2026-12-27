import { test } from "node:test";
import assert from "node:assert/strict";
import {
  framedPage,
  isWholeDom,
  isWholeImage,
  measurementOf,
} from "../../plugins/annetaan/scripts/pure/page.ts";

test("measurementOf reads the height in the printed title, and tells whether it fits up to 8000", () => {
  const dom = (title: string): string => `<html><head><title>${title}</title></head></html>`;
  for (const height of [1, 1338, 8000]) {
    assert.deepEqual(measurementOf(dom(String(height))), { kind: "fits", height });
  }
  for (const height of [8001, 9120]) {
    assert.deepEqual(measurementOf(dom(String(height))), { kind: "too tall", height });
  }
  for (const title of ["", "0", "480x900", "NaN"]) {
    assert.deepEqual(measurementOf(dom(title)), { kind: "not measurable" }, title);
  }
});

test("framedPage frames the page as it was written, 480 wide and at the height asked", () => {
  const framed = framedPage('<style>.a{height:100vh}</style><p class="x">a & b', 900);
  assert.ok(framed.includes('sandbox="allow-same-origin" width="480" height="900"'));
  assert.ok(
    framed.includes('srcdoc="<style>.a{height:100vh}</style><p class=&quot;x&quot;>a &amp; b"'),
  );
});

test("a printed page is whole with its title and its end", () => {
  const dom = "<html><head><title>900</title></head><body></body></html>\n";
  assert.equal(isWholeDom(dom), true);
  for (const cut of ["", dom.slice(0, -3), dom.slice(0, 30), dom.replace("900", "")]) {
    assert.equal(isWholeDom(cut), false, cut);
  }
});

test("an image is whole with its header, its drawn size and its end", () => {
  const png =
    "89504e470d0a1a0a0000000d49484452000003c00000070808020000000000000000000000000049454e44ae426082";
  assert.equal(isWholeImage(png, 900), true);
  assert.equal(isWholeImage(png, 901), false);
  for (const cut of ["", png.slice(0, -2), png.slice(0, 40), png.slice(16)]) {
    assert.equal(isWholeImage(cut, 900), false, cut);
  }
});
