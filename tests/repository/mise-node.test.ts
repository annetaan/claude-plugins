import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

test("mise.toml pins the Node.js that every job of test.yml but old-node sets up", () => {
  const pinned = /^node = "([^"]+)"$/mu.exec(read("mise.toml"))?.[1];
  const jobs = /^jobs:\n((?: .*\n|\n)*)/mu.exec(read(".github/workflows/test.yml"))?.[1] ?? "";
  const versions = [...jobs.matchAll(/^ {2}(\S+):\n((?: {4}.*\n|\n)*)/gmu)]
    .filter(([, name]) => name !== "old-node")
    .flatMap(([, name, body]) =>
      [...(body ?? "").matchAll(/^ +node-version: (\S+)$/gmu)].map(([, version]) => ({
        name,
        version,
      })),
    );
  assert.notEqual(pinned, undefined, 'mise.toml has no node = "<version>" line');
  assert.notEqual(versions.length, 0, "no job of .github/workflows/test.yml sets a node-version");
  const differing = versions.filter(({ version }) => version !== pinned).map(({ name }) => name);
  assert.deepEqual(
    differing,
    [],
    `jobs whose node-version differs from mise.toml's ${pinned}: ${differing.join(", ")}`,
  );
});
