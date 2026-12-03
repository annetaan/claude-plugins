import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { formatTable, measureRoles } from "./role-words-model.ts";

const PLUGIN = "plugins/annetaan";
const USAGE = "usage: bash tests/role-words.sh [--json] [<root>]";

const args = process.argv.slice(2);
const json = args[0] === "--json";
const rest = json ? args.slice(1) : args;
if (rest.length > 1 || rest.some((arg) => arg.startsWith("-"))) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(1);
}
const root = rest[0] ?? join(import.meta.dirname, "..");

try {
  const plugin = join(root, PLUGIN);
  const files = new Map(
    readdirSync(plugin, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [`${PLUGIN}/${relative(plugin, path)}`, readFileSync(path, "utf8")] as const;
      }),
  );
  const reports = measureRoles(files);
  process.stdout.write(
    json ? `${JSON.stringify({ roles: reports }, null, 2)}\n` : formatTable(reports),
  );
} catch (error) {
  process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
