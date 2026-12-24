import { squeeze } from "./text.ts";

const fieldOf = (resultJson: string, name: "structured_output" | "result"): unknown => {
  try {
    return (JSON.parse(resultJson) as Readonly<Record<string, unknown>>)[name] ?? null;
  } catch {
    return null;
  }
};

export const structuredOf = (resultJson: string): unknown =>
  fieldOf(resultJson, "structured_output");

export const refusalOf = (resultJson: string): string | null => {
  const result = fieldOf(resultJson, "result");
  return typeof result === "string" ? squeeze(result) : null;
};
