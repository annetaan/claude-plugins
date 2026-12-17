export type PowerSource = "ac" | "battery";

export const acSleepOf = (pmsetCustom: string): number | null => {
  const section = /^AC Power:\n((?:[ \t].*(?:\n|$))*)/mu.exec(pmsetCustom)?.[1] ?? "";
  const value = /^\s+sleep\s+(\d+)/mu.exec(section)?.[1];
  return value === undefined ? null : Number(value);
};

export const powerSourceOf = (pmsetBatt: string): PowerSource =>
  (pmsetBatt.split("\n")[0] ?? "").includes("'AC Power'") ? "ac" : "battery";
