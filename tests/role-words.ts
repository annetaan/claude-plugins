import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import {
  ROLES,
  checkRoles,
  formatFindings,
  formatTable,
  measureRoles,
} from "./role-words-model.ts";

const PLUGIN = "plugins/annetaan";
const USAGE = "usage: bash tests/role-words.sh [--json|--check] [<root>]";
const MODES: ReadonlySet<string> = new Set(["--json", "--check"]);

const args = process.argv.slice(2);
const flags = args.filter((arg) => arg.startsWith("-"));
const rest = args.filter((arg) => !arg.startsWith("-"));
if (flags.length > 1 || rest.length > 1 || flags.some((flag) => !MODES.has(flag))) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(1);
}
const mode = flags[0];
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
  if (mode === "--check") {
    const findings = checkRoles(files);
    if (findings.length > 0) {
      process.stderr.write(formatFindings(findings));
      process.exit(1);
    }
    process.stdout.write(`ok: ${ROLES.length} roles checked\n`);
  } else {
    const reports = measureRoles(files);
    process.stdout.write(
      mode === "--json" ? `${JSON.stringify({ roles: reports }, null, 2)}\n` : formatTable(reports),
    );
  }
} catch (error) {
  process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
