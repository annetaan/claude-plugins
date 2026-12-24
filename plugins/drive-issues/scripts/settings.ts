import { worktreeList } from "./clone.ts";
import { run } from "./command.ts";
import { skillFile } from "./installed-skills.ts";
import { originDefault } from "./open-issues.ts";
import { parseSettings, SETTINGS_PATH, type DriveSettings } from "./pure/settings-file.ts";
import { squeeze } from "./pure/text.ts";
import { entry, Failure, statusLine, UsageError } from "./status.ts";

const USAGE = `usage: settings.sh show <dir>            the settings of the clone at <dir>, read from ${SETTINGS_PATH}
                                         on origin's default branch: ref, origin/<branch>, or null when that branch
                                         cannot be read, and warning then says why; file, whether the file is there; and
                                         driveRuns, excludeLabels, settledFiles and skills, each with lines, every front
                                         matter line of its key, verbatim and in file order, and value or problems.
                                         driveRuns is null and the two lists are empty with no line. skills without
                                         an entry is a problem
       settings.sh skill <dir> <skill>   path, the SKILL.md of <plugin>:<skill> or <skill> as installed for the clone at
                                         <dir>, or null when it is not installed
Every subcommand prints one JSON object with "status" and exits 0.
Exit 1 means a usage error, <dir> is not inside a git clone, or the installed plugins cannot be read.
`;

const fileAt = (top: string, ref: string): string | null => {
  const shown = run(["git", "-C", top, "show", `${ref}:${SETTINGS_PATH}`]);
  return shown.code === 0 ? shown.stdout : null;
};

export const settingsAt = (top: string, ref: string): DriveSettings =>
  parseSettings(fileAt(top, ref));

const mainOf = (dir: string): string => worktreeList(dir)[0]?.path ?? dir;

type DefaultRef =
  | { readonly ref: string; readonly warning: null }
  | { readonly ref: null; readonly warning: string };

const defaultRef = (main: string): DefaultRef => {
  try {
    return { ref: originDefault(main).ref, warning: null };
  } catch (error) {
    if (error instanceof Failure) {
      return { ref: null, warning: squeeze(error.message) };
    }
    throw error;
  }
};

const show = (dir: string): string => {
  const main = mainOf(dir);
  const { ref, warning } = defaultRef(main);
  const text = ref === null ? null : fileAt(main, ref);
  return statusLine({ status: "ok", ref, warning, file: text !== null, ...parseSettings(text) });
};

const skill = (dir: string, name: string): string =>
  statusLine({ status: "ok", path: skillFile(mainOf(dir), name) });

const main = (args: readonly string[]): string => {
  const [sub, dir, name] = args;
  if (sub === "show" && dir !== undefined && args.length === 2) {
    return show(dir);
  }
  if (sub === "skill" && dir !== undefined && name !== undefined && args.length === 3) {
    return skill(dir, name);
  }
  throw new UsageError("");
};

entry(import.meta.url, "settings", USAGE, main);
