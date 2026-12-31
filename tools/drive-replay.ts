import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import {
  reportOf,
  seenIn,
  type Replayed,
  type Seen,
  type Source,
} from "./drive-replay-decisions.ts";
import { statesOf } from "./drive-replay-state.ts";

const ROOT = join(import.meta.dirname, "..");
const QUINT = join(ROOT, "node_modules/.bin/quint");
const MODEL = join(ROOT, "plugins/drive-issues/skills/drive/model/coordination.qnt");

const MAX_STEPS = 150;
const BATCH_TRACES = 50;
const BATCH_SEED = "0x20d";
const AIMED_SAMPLES = 5000;

const AIMED: Readonly<Record<string, string>> = {
  tookOver: "0x8d5465",
  takeoverDropped: "0xaae30a",
  orphanTakeover: "0xab44e1104f1cd6f6",
  claimGone: "0x36b9f5a",
  yielded: "0x1e69f4d",
  orphanGone: "0xd821ac2",
  giveBackDropped: "0xe543f6f",
  claimReturned: "0x4edb399",
  returnFinished: "0x6f2903c",
};

const USAGE = `usage: bash tools/drive-replay.sh [--seed=<0x...> [--trace=<1-${BATCH_TRACES}>]]`;

const quint = (
  args: readonly string[],
): Promise<{ readonly code: number; readonly output: string }> =>
  new Promise((resolve, reject) => {
    const child = spawn(
      QUINT,
      ["run", MODEL, "--mbt", "--no-invariant", `--max-steps=${MAX_STEPS}`, ...args],
      {
        cwd: ROOT,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
      },
    );
    const output: Buffer[] = [];
    const hold = (chunk: Buffer): void => {
      output.push(chunk);
    };
    child.stdout.on("data", hold);
    child.stderr.on("data", hold);
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code: code ?? 1, output: Buffer.concat(output).toString("utf8") });
    });
  });

const tracesIn = (dir: string, name: string): string =>
  `--out-itf=${join(dir, name)}_{seq}.itf.json`;

const seenInFile = (dir: string, name: string, index: number, source: Source): readonly Seen[] =>
  seenIn(
    source,
    statesOf(JSON.parse(readFileSync(join(dir, `${name}_${index}.itf.json`), "utf8"))),
  );

type Wrote = {
  readonly traces: number;
  readonly seen: readonly Seen[];
  readonly notes: readonly string[];
};

const sampled = async (
  dir: string,
  seed: string,
  samples: number,
  traces: readonly (number | null)[],
): Promise<Wrote> => {
  const { code, output } = await quint([
    `--seed=${seed}`,
    `--max-samples=${samples}`,
    `--n-traces=${samples}`,
    "--verbosity=1",
    tracesIn(dir, "sampled"),
  ]);
  if (code !== 0) {
    throw new Error(`Quint wrote no traces for seed ${seed}\n${output}`);
  }
  return {
    traces: traces.length,
    seen: traces.flatMap((trace) => seenInFile(dir, "sampled", (trace ?? 1) - 1, { seed, trace })),
    notes: [],
  };
};

const REPORTED_SEED = /"seed":(\d+)/u;

const aimed = async (dir: string, observation: string, pinned: string): Promise<Wrote> => {
  const result = join(dir, `${observation}.json`);
  const { code, output } = await quint([
    `--seed=${pinned}`,
    `--max-samples=${AIMED_SAMPLES}`,
    `--observation=${observation}`,
    `--out=${result}`,
    tracesIn(dir, observation),
  ]);
  if (code !== 0) {
    throw new Error(
      `no trace of ${AIMED_SAMPLES} from seed ${pinned} reached ${observation}\n${output}`,
    );
  }
  const reported = REPORTED_SEED.exec(readFileSync(result, "utf8"))?.[1];
  if (reported === undefined) {
    throw new Error(`Quint reported no seed for ${observation}`);
  }
  const seed = `0x${BigInt(reported).toString(16)}`;
  return {
    traces: 1,
    seen: seenInFile(dir, observation, 0, { seed, trace: null }),
    notes:
      seed === pinned
        ? []
        : [`${observation}: seed ${pinned} no longer reaches it first, pin ${seed} instead`],
  };
};

const inParallel = async <T>(
  jobs: readonly (() => Promise<T>)[],
  width: number,
): Promise<readonly T[]> => {
  const queue = jobs.entries();
  const done: (readonly [number, T])[] = [];
  const worker = async (): Promise<void> => {
    for (const [index, job] of queue) {
      done.push([index, await job()]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, worker));
  return done.toSorted(([a], [b]) => a - b).map(([, value]) => value);
};

type Request =
  | { readonly kind: "pinned" }
  | { readonly kind: "seed"; readonly seed: string }
  | { readonly kind: "trace"; readonly seed: string; readonly trace: number };

const SEED_ARG = /^--seed=(0x[0-9a-f]+)$/u;
const TRACE_ARG = /^--trace=([1-9]\d*)$/u;

const requestOf = (args: readonly string[]): Request | null => {
  if (args.length === 0) {
    return { kind: "pinned" };
  }
  const seed = SEED_ARG.exec(args[0] ?? "")?.[1];
  if (seed === undefined || args.length > 2) {
    return null;
  }
  if (args.length === 1) {
    return { kind: "seed", seed };
  }
  const trace = Number(TRACE_ARG.exec(args[1] ?? "")?.[1]);
  return trace <= BATCH_TRACES ? { kind: "trace", seed, trace } : null;
};

const EVERY_TRACE = Array.from({ length: BATCH_TRACES }, (_, index) => index + 1);

const jobsOf = (dir: string, request: Request): readonly (() => Promise<Wrote>)[] => {
  switch (request.kind) {
    case "pinned":
      return [
        () => sampled(dir, BATCH_SEED, BATCH_TRACES, EVERY_TRACE),
        ...Object.entries(AIMED).map(
          ([observation, seed]) =>
            () =>
              aimed(dir, observation, seed),
        ),
      ];
    case "seed":
      return [() => sampled(dir, request.seed, 1, [null])];
    case "trace":
      return [() => sampled(dir, request.seed, BATCH_TRACES, [request.trace])];
  }
};

const replayed = async (request: Request): Promise<boolean> => {
  const dir = mkdtempSync(join(tmpdir(), "drive-replay-"));
  try {
    const wrote = await inParallel(jobsOf(dir, request), cpus().length);
    const all: Replayed = {
      traces: wrote.reduce((sum, { traces }) => sum + traces, 0),
      seen: wrote.flatMap(({ seen }) => seen),
      rows: request.kind === "pinned" ? "required" : "any",
    };
    const { text, passed } = reportOf(all);
    process.stdout.write([...wrote.flatMap(({ notes }) => notes), text].join("\n"));
    return passed;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const request = requestOf(process.argv.slice(2));
if (request === null) {
  process.stderr.write(`${USAGE}\n`);
  process.exitCode = 2;
} else {
  process.exitCode = (await replayed(request)) ? 0 : 1;
}
