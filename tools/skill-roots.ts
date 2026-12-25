const NAME = "[A-Za-z_][A-Za-z0-9_]*";
const FENCE = /^\s*(```|~~~)/;
const DECLARES = new RegExp(`\`\\$(${NAME})\` below means \`\\$\\{CLAUDE_SKILL_DIR\\}\``);

export type Line = { readonly i: number; readonly line: string; readonly fenced: boolean };

export const splitLines = (text: string): readonly Line[] => {
  const out: Line[] = [];
  let fence: string | null = null;
  for (const [index, line] of text.split("\n").entries()) {
    const marker = FENCE.exec(line)?.[1] ?? null;
    if (fence !== null) {
      out.push({ i: index + 1, line, fenced: true });
      if (marker === fence) {
        fence = null;
      }
    } else if (marker !== null) {
      fence = marker;
      out.push({ i: index + 1, line, fenced: true });
    } else {
      out.push({ i: index + 1, line, fenced: false });
    }
  }
  return out;
};

export const declaredName = (skillText: string): string | undefined =>
  DECLARES.exec(skillText)?.[1];

export const openingOf = (lines: readonly Line[]): string => {
  const firstH2 =
    lines.find(({ line, fenced }) => !fenced && line.startsWith("## "))?.i ?? lines.length + 1;
  return lines
    .filter(({ i }) => i < firstH2)
    .map(({ line }) => line)
    .join("\n");
};

export const rootsOf = (
  own: string | null,
  opening: string,
  declares: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> =>
  new Map(
    [...declares].flatMap(([s, n]): (readonly [string, string])[] =>
      s === own || (own !== null && opening.includes(`\`$${n}\``)) ? [[n, s]] : [],
    ),
  );
