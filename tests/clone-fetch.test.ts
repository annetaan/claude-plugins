import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const plugin = join(import.meta.dirname, "../plugins/annetaan");

const KEPT: readonly (readonly [string, string])[] = [
  ["skills/workflow/scripts/level.ts", '"git fetch failed"'],
];

const LITERAL = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
const GIT_FETCH = /\bgit\b.*\bfetch\b/s;
const SH_LINE = /\bgit\b.*\bfetch\b|\bfetch\b.*\bgit\b|["']fetch["']/;

const filesIn = (dir: string): readonly string[] =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => name.endsWith(".ts") || name.endsWith(".sh"))
        .map((name) => join(dir, name))
    : [];

const sources = (): readonly string[] => {
  const dirs = [join(plugin, "scripts"), join(plugin, "scripts/pure")];
  for (const skill of readdirSync(join(plugin, "skills"))) {
    dirs.push(
      join(plugin, "skills", skill, "scripts"),
      join(plugin, "skills", skill, "scripts/pure"),
    );
  }
  return dirs.flatMap(filesIn).toSorted();
};

const lineAt = (text: string, index: number): number => text.slice(0, index).split("\n").length;

const tsHits = (text: string): readonly (readonly [number, string])[] =>
  [...text.matchAll(LITERAL)].flatMap((found) => {
    const body = found[0].slice(1, -1);
    if (body !== "fetch" && !GIT_FETCH.test(body)) {
      return [];
    }
    const n = lineAt(text, found.index);
    return [[n, text.split("\n")[n - 1] ?? ""] as const];
  });

const shHits = (text: string): readonly (readonly [number, string])[] => {
  const hits: (readonly [number, string])[] = [];
  let n = 1;
  for (const line of text.split(/(?<!\\)\n/)) {
    const joined = line.split("\\\n").join(" ");
    if (SH_LINE.test(joined)) {
      hits.push([n, joined]);
    }
    n += line.split("\n").length;
  }
  return hits;
};

test("no script but scripts/fetch.ts runs git fetch", () => {
  const hits = sources().flatMap((path) => {
    const rel = relative(plugin, path);
    if (rel === "scripts/fetch.ts") {
      return [];
    }
    const text = readFileSync(path, "utf8");
    return (path.endsWith(".ts") ? tsHits(text) : shHits(text))
      .filter(([, line]) => !KEPT.some(([file, kept]) => rel === file && line.includes(kept)))
      .map(([n, line]) => `${rel}:${n}: ${line.trim()}`);
  });
  assert.deepEqual(hits, [], `git fetch outside scripts/fetch.ts:\n${hits.join("\n")}`);
});
