import { run } from "./command.ts";
import { acSleepOf, powerSourceOf, type PowerSource } from "./pure/pmset.ts";

export type MacSleep = { readonly sleep: number; readonly power: PowerSource };

export const macSleep = (): MacSleep | null => {
  const custom = run(["pmset", "-g", "custom"]);
  const batt = run(["pmset", "-g", "batt"]);
  if (custom.code !== 0 || batt.code !== 0) {
    return null;
  }
  const sleep = acSleepOf(custom.stdout);
  return sleep === null ? null : { sleep, power: powerSourceOf(batt.stdout) };
};
