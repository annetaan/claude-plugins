import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dirname, "../..");
const plugins = join(root, "plugins");
const LIMIT = 1536;

const frontmatterFiles = (): readonly string[] =>
  readdirSync(plugins, { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        (entry.name === "SKILL.md" ||
          (entry.name.endsWith(".md") && entry.parentPath.endsWith("/agents"))),
    )
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted();

const descriptionOf = (text: string): string | undefined => {
  const lines = text.split("\n");
  if (lines[0] !== "---") return undefined;
  const end = lines.indexOf("---", 1);
  return lines
    .slice(1, end)
    .find((line) => line.startsWith("description: "))
    ?.slice("description: ".length);
};

test("the scan finds every skill and agent file", () => {
  const files = frontmatterFiles().map((file) => relative(plugins, file));
  assert.ok(files.includes("annetaan/skills/workflow/SKILL.md"));
  assert.ok(files.includes("annetaan/agents/workflow-worker.md"));
  assert.ok(files.includes("drive-issues/skills/settings/SKILL.md"));
  assert.ok(files.includes("remote-launcher/skills/start/SKILL.md"));
});

test(`every skill and agent description fits in ${LIMIT} characters`, () => {
  for (const file of frontmatterFiles()) {
    const description = descriptionOf(readFileSync(file, "utf8"));
    assert.notEqual(description, undefined, `${relative(root, file)} has no description`);
    assert.ok(
      (description ?? "").length <= LIMIT,
      `${relative(root, file)}: the description is ${(description ?? "").length} characters, over ${LIMIT}`,
    );
  }
});
