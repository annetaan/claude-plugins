import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ROADMAP_FIXES,
  roadmapFiles,
  roadmapParse,
} from "../../plugins/annetaan/scripts/pure/roadmap-file.ts";

test("every roadmap reason carries a fix that names the shape to write", () => {
  for (const [code, fix] of Object.entries(ROADMAP_FIXES)) {
    assert.match(fix, /`[^`]+`/u, code);
  }
  assert.match(ROADMAP_FIXES["no-file"], /`roadmap\.md`.*`docs\/ROADMAP\.md`/u);
});

test("a title after the first entry is a reason", () => {
  assert.deepEqual(roadmapParse("## X\n\n# T\n").reasons, [
    { code: "title-after-entry", fix: ROADMAP_FIXES["title-after-entry"], line: 3 },
  ]);
});

test("a heading in Japanese is an entry", () => {
  const parsed = roadmapParse("# ロードマップ\n\n## 設計\n\n本文。\n\n## 実装\n\n本文。\n");
  assert.deepEqual(parsed.entries, [
    { heading: "設計", start: 3, end: 6 },
    { heading: "実装", start: 7, end: 9 },
  ]);
  assert.deepEqual(parsed.reasons, []);
});

test("a setext underline is a reason, and a list item above a rule is not", () => {
  assert.deepEqual(roadmapParse("# R\n\n設計\n----\n").reasons, [
    { code: "setext-heading", fix: ROADMAP_FIXES["setext-heading"], line: 3, heading: "設計" },
  ]);
  assert.deepEqual(roadmapParse("# R\n\n- 項目\n---\n").reasons, []);
  assert.deepEqual(roadmapParse("# R\n\n1. 項目\n===\n").reasons, []);
});

test("a duplicate heading, an empty one and a second title are reasons", () => {
  assert.deepEqual(roadmapParse("# A\n# B\n\n## X\n\n## X\n\n##\n").reasons, [
    { code: "several-titles", fix: ROADMAP_FIXES["several-titles"], line: 2 },
    { code: "duplicate-heading", fix: ROADMAP_FIXES["duplicate-heading"], line: 6, heading: "X" },
    { code: "empty-heading", fix: ROADMAP_FIXES["empty-heading"], line: 8 },
  ]);
});

test("a heading inside a fence or in front matter is no entry", () => {
  assert.deepEqual(roadmapParse("---\ntitle: x\n---\n```\n## 中\n```\n## 外\n").entries, [
    { heading: "外", start: 7, end: 7 },
  ]);
});

test("roadmapFiles takes one file, and names none or several", () => {
  assert.deepEqual(roadmapFiles(["docs/roadmap.md"]), {
    files: ["docs/roadmap.md"],
    path: "docs/roadmap.md",
    reasons: [],
  });
  assert.deepEqual(roadmapFiles([]).reasons, [{ code: "no-file", fix: ROADMAP_FIXES["no-file"] }]);
  assert.deepEqual(roadmapFiles(["ROADMAP.md", "roadmap.md"]), {
    files: ["roadmap.md", "ROADMAP.md"],
    path: null,
    reasons: [{ code: "several-files", fix: ROADMAP_FIXES["several-files"] }],
  });
});
