import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { replayLine, verdictOf } from "./model-verdict.ts";

const MAX_STEPS = 150;
const MAX_SAMPLES = 22_000;

const ROOT = join(import.meta.dirname, "..");
const QUINT = join(ROOT, "node_modules/.bin/quint");

const USAGE = "usage: bash tools/model-check.sh [--seed=<0x...>] [<model.qnt>]";

const quint = (
  model: string,
  extra: readonly string[],
): { readonly output: string; readonly code: number } => {
  const result = spawnSync(
    QUINT,
    ["run", resolve(model), `--max-steps=${MAX_STEPS}`, `--max-samples=${MAX_SAMPLES}`, ...extra],
    {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
    },
  );
  return {
    output:
      result.error === undefined ? `${result.stdout}${result.stderr}` : `${result.error.message}\n`,
    code: result.status ?? 1,
  };
};

const searched = (model: string): boolean => {
  const { output, code } = quint(model, ["--verbosity=1"]);
  const verdict = verdictOf(readFileSync(resolve(model), "utf8"), output, code);
  switch (verdict.kind) {
    case "ok":
      process.stdout.write(`ok ${model}\n`);
      return true;
    case "broken":
      process.stdout.write(
        `FAIL ${model}\n${output}${verdict.seed === null ? "" : `${replayLine(model, verdict.seed)}\n`}`,
      );
      return false;
    case "unreached":
      process.stdout.write(
        `FAIL ${model}: no trace reached ${verdict.observations.join(", ")}, so the search says nothing about them\n`,
      );
      return false;
    case "unchecked":
      process.stdout.write(
        `FAIL ${model}: declares no ${verdict.missing.join(" and no ")}, so the search cannot check it\n`,
      );
      return false;
  }
};

const tracked = (): readonly string[] => {
  const result = spawnSync("git", ["ls-files", "--", "*.qnt"], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (result.status !== 0) {
    process.exit(1);
  }
  return result.stdout.split("\n").filter((line) => line !== "");
};

const args = process.argv.slice(2);
const seed = /^--seed=(0x[0-9a-f]+)$/u.exec(args[0] ?? "")?.[1];

if (seed !== undefined && args.length === 2 && args[1] !== undefined) {
  const { output, code } = quint(args[1], ["--verbosity=3", `--seed=${seed}`]);
  process.stdout.write(output);
  process.exit(code === 0 ? 0 : 1);
} else if (args.length <= 1 && !(args[0] ?? "").startsWith("-")) {
  const models = args.length === 1 && args[0] !== undefined ? [args[0]] : tracked();
  const results = models.map(searched);
  process.exit(results.every(Boolean) ? 0 : 1);
} else {
  process.stderr.write(`${USAGE}\n`);
  process.exit(2);
}
