import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { formatReads, sessionReads, type SessionLog } from "./role-reads.ts";
import {
  ROLES,
  checkRoles,
  formatFindings,
  formatTable,
  measureRoles,
} from "./role-words-model.ts";

const PLUGIN = "plugins/annetaan";
const USAGE =
  "usage: bash tests/role-words.sh [--json|--check] [<root>] | --reads <session.jsonl>...";
const MODES: ReadonlySet<string> = new Set(["--json", "--check", "--reads"]);

const args = process.argv.slice(2);
const flags = args.filter((arg) => arg.startsWith("-"));
const rest = args.filter((arg) => !arg.startsWith("-"));
const mode = flags[0];
if (
  flags.length > 1 ||
  flags.some((flag) => !MODES.has(flag)) ||
  (mode === "--reads" ? rest.length === 0 : rest.length > 1)
) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(1);
}

const linesOf = (path: string): readonly unknown[] =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      try {
        return JSON.parse(line) as unknown;
      } catch {
        throw new Error(`${path} has a line that is not JSON`);
      }
    });

const subagentsOf = (main: string): readonly SessionLog[] => {
  const dir = join(dirname(main), basename(main, ".jsonl"), "subagents");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.startsWith("agent-") && name.endsWith(".jsonl"))
    .map((name) => {
      const path = join(dir, name);
      const meta = JSON.parse(readFileSync(path.replace(/\.jsonl$/, ".meta.json"), "utf8")) as {
        readonly agentType?: string;
        readonly description?: string;
      };
      return {
        path,
        ...(meta.agentType === undefined ? {} : { agentType: meta.agentType }),
        ...(meta.description === undefined ? {} : { description: meta.description }),
        lines: linesOf(path),
      };
    });
};

const pluginFiles = (): ReadonlyMap<string, string> => {
  const plugin = join(rest[0] ?? join(import.meta.dirname, ".."), PLUGIN);
  return new Map(
    readdirSync(plugin, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [`${PLUGIN}/${relative(plugin, path)}`, readFileSync(path, "utf8")] as const;
      }),
  );
};

try {
  if (mode === "--reads") {
    process.stdout.write(
      formatReads(
        rest.flatMap((path) => sessionReads({ path, lines: linesOf(path) }, subagentsOf(path))),
      ),
    );
  } else if (mode === "--check") {
    const findings = checkRoles(pluginFiles());
    if (findings.length > 0) {
      process.stderr.write(formatFindings(findings));
      process.exit(1);
    }
    process.stdout.write(`ok: ${ROLES.length} roles checked\n`);
  } else {
    const reports = measureRoles(pluginFiles());
    process.stdout.write(
      mode === "--json" ? `${JSON.stringify({ roles: reports }, null, 2)}\n` : formatTable(reports),
    );
  }
} catch (error) {
  process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
