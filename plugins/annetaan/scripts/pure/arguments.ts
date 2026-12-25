export type Read<T> = { readonly value: T } | { readonly problem: string };

export type Kind<T> = { readonly shown: string; readonly read: (text: string) => Read<T> };

type Count = "one" | "optional" | "many" | "some";

type Given = readonly (readonly string[])[];

export type Slot<T> = {
  readonly count: Count;
  readonly shown: string;
  readonly words: number;
  readonly read: (given: Given) => Read<T>;
};

type Slots = Readonly<Record<string, Slot<unknown>>>;

export type Command<Out> = {
  readonly about: string;
  readonly takes: Slots;
  readonly flags: Slots;
  readonly call: (words: readonly string[]) => Read<{ readonly run: () => Out }>;
};

export type Form<Out> = {
  readonly script: string;
  readonly lead: string;
  readonly tail: string;
} & (
  | { readonly commands: Readonly<Record<string, Command<Out>>> }
  | { readonly command: Command<Out> }
);

export const text = (name: string): Kind<string> => ({
  shown: `<${name}>`,
  read: (given) => ({ value: given }),
});

export const matching = <T>(
  shown: string,
  read: (text: string) => T | null,
  wanted: string,
): Kind<T> => ({
  shown,
  read: (given) => {
    const value = read(given);
    return value === null ? { problem: `not ${wanted}: ${given}` } : { value };
  },
});

export const oneOf = <const W extends string>(words: readonly W[]): Kind<W> =>
  matching(
    words.join("|"),
    (given) => words.find((word) => word === given) ?? null,
    words.join(", "),
  );

const first = <T>(kind: Kind<T>, given: Given): Read<T> => kind.read(given[0]?.[0] ?? "");

const every = <T>(kind: Kind<T>, given: Given): Read<readonly T[]> => {
  const values: T[] = [];
  for (const word of given.flat()) {
    const read = kind.read(word);
    if ("problem" in read) {
      return read;
    }
    values.push(read.value);
  }
  return { value: values };
};

export const required = <T>(kind: Kind<T>): Slot<T> => ({
  count: "one",
  shown: kind.shown,
  words: 1,
  read: (given) => first(kind, given),
});

export const optional = <T>(kind: Kind<T>): Slot<T | null> => ({
  count: "optional",
  shown: kind.shown,
  words: 1,
  read: (given) => (given.length === 0 ? { value: null } : first(kind, given)),
});

export const many = <T>(kind: Kind<T>): Slot<readonly T[]> => ({
  count: "many",
  shown: kind.shown,
  words: 1,
  read: (given) => every(kind, given),
});

export const some = <T>(kind: Kind<T>): Slot<readonly T[]> => ({ ...many(kind), count: "some" });

export const present: Slot<boolean> = {
  count: "optional",
  shown: "",
  words: 0,
  read: (given) => ({ value: given.length > 0 }),
};

export const optionalPair = (
  one: string,
  other: string,
): Slot<readonly [string, string] | null> => ({
  count: "optional",
  shown: `<${one}> <${other}>`,
  words: 2,
  read: ([pair]) => ({ value: pair === undefined ? null : [pair[0] ?? "", pair[1] ?? ""] }),
});

const entriesOf = <T>(record: Readonly<Record<string, T>>): readonly (readonly [string, T])[] =>
  Object.entries(record);

const repeats = ({ count }: Slot<unknown>): boolean => count === "many" || count === "some";

const needed = ({ count }: Slot<unknown>): boolean => count === "one" || count === "some";

type Split = {
  readonly plain: readonly string[];
  readonly found: ReadonlyMap<string, Given>;
};

const split = (flags: Slots, words: readonly string[]): Read<Split> => {
  const flagged = Object.keys(flags).length > 0;
  const plain: string[] = [];
  const found = new Map<string, Given>();
  let at = 0;
  while (at < words.length) {
    const word = words[at] ?? "";
    at += 1;
    const slot = Object.hasOwn(flags, word) ? flags[word] : undefined;
    if (slot === undefined) {
      if (flagged && word.startsWith("-") && word !== "-") {
        return { problem: `unknown flag: ${word}` };
      }
      plain.push(word);
      continue;
    }
    const before = found.get(word) ?? [];
    if (before.length > 0 && !repeats(slot)) {
      return { problem: `${word} given twice` };
    }
    const values = words.slice(at, at + slot.words);
    if (values.length < slot.words) {
      return { problem: `${word} needs ${slot.shown}` };
    }
    found.set(word, [...before, values]);
    at += slot.words;
  }
  return { value: { plain, found } };
};

type Filled = {
  readonly key: string;
  readonly label: string;
  readonly slot: Slot<unknown>;
  readonly given: Given;
};

const filledOf = (takes: Slots, flags: Slots, { plain, found }: Split): Read<readonly Filled[]> => {
  const places = entriesOf(takes);
  const last = places.at(-1)?.[1];
  const open = last !== undefined && repeats(last);
  const extra = open ? undefined : plain[places.length];
  if (extra !== undefined) {
    return { problem: `unexpected argument: ${extra}` };
  }
  const filled: readonly Filled[] = [
    ...places.map(([key, slot], at) => ({
      key,
      label: slot.shown,
      slot,
      given: plain.slice(at, open && slot === last ? undefined : at + 1).map((word) => [word]),
    })),
    ...entriesOf(flags).map(([key, slot]) => ({
      key,
      label: key,
      slot,
      given: found.get(key) ?? [],
    })),
  ];
  const missing = filled.filter(({ slot, given }) => needed(slot) && given.length === 0);
  return missing.length === 0
    ? { value: filled }
    : { problem: `missing ${missing.map(({ label }) => label).join(", ")}` };
};

const valuesOf = (filled: readonly Filled[]): Read<Readonly<Record<string, unknown>>> => {
  const values: Record<string, unknown> = {};
  for (const { key, label, slot, given } of filled) {
    const read = slot.read(given);
    if ("problem" in read) {
      return { problem: `${label}: ${read.problem}` };
    }
    values[key] = read.value;
  }
  return { value: values };
};

export const command = <P, F, Out>(declared: {
  readonly about: string;
  readonly takes: { readonly [K in keyof P]: Slot<P[K]> };
  readonly flags: { readonly [K in keyof F]: Slot<F[K]> };
  readonly run: (given: P & F) => Out;
}): Command<Out> => {
  const takes: Slots = { ...declared.takes };
  const flags: Slots = { ...declared.flags };
  return {
    about: declared.about,
    takes,
    flags,
    call: (words) => {
      const parts = split(flags, words);
      if ("problem" in parts) {
        return parts;
      }
      const filled = filledOf(takes, flags, parts.value);
      if ("problem" in filled) {
        return filled;
      }
      const values = valuesOf(filled.value);
      return "problem" in values
        ? values
        : { value: { run: () => declared.run(values.value as P & F) } };
    },
  };
};

const placed = (count: Count, shown: string): string =>
  ({ one: shown, optional: `[${shown}]`, some: `${shown}...`, many: `[${shown}]...` })[count];

type Named<Out> = { readonly name: string; readonly command: Command<Out> };

const synopsisOf = <Out>({ name, command: { takes, flags } }: Named<Out>): string =>
  [
    name,
    ...Object.values(takes).map(({ count, shown }) => placed(count, shown)),
    ...entriesOf(flags).map(([flag, { count, shown }]) =>
      placed(count, shown === "" ? flag : `${flag} ${shown}`),
    ),
  ].join(" ");

const namedIn = <Out>(form: Form<Out>): readonly Named<Out>[] =>
  "command" in form
    ? [{ name: `${form.script}.sh`, command: form.command }]
    : entriesOf(form.commands).map(([sub, one]) => ({
        name: `${form.script}.sh ${sub}`,
        command: one,
      }));

type Chosen<Out> = { readonly named: Named<Out>; readonly rest: readonly string[] };

const chosenOf = <Out>(form: Form<Out>, words: readonly string[]): Read<Chosen<Out>> => {
  if ("command" in form) {
    return {
      value: { named: { name: `${form.script}.sh`, command: form.command }, rest: words },
    };
  }
  const [sub, ...rest] = words;
  if (sub === undefined) {
    return { problem: "missing subcommand" };
  }
  const chosen = Object.hasOwn(form.commands, sub) ? form.commands[sub] : undefined;
  return chosen === undefined
    ? { problem: `unknown subcommand: ${sub}` }
    : { value: { named: { name: `${form.script}.sh ${sub}`, command: chosen }, rest } };
};

export const callOf = <Out>(
  form: Form<Out>,
  words: readonly string[],
): Read<{ readonly run: () => Out }> => {
  const chosen = chosenOf(form, words);
  return "problem" in chosen ? chosen : chosen.value.named.command.call(chosen.value.rest);
};

const usageLines = <Out>(named: readonly Named<Out>[]): string =>
  `usage: ${named.map(synopsisOf).join("\n       ")}`;

export const usageOf = <Out>(form: Form<Out>, words: readonly string[]): string => {
  const chosen = chosenOf(form, words);
  return usageLines("problem" in chosen ? namedIn(form) : [chosen.value.named]);
};

const indented = (lines: string): string => lines.trimEnd().replace(/^(?=.)/gmu, "  ");

export const helpOf = <Out>(form: Form<Out>): string => {
  const named = namedIn(form);
  const parts = [
    usageLines(named),
    form.lead.trimEnd(),
    named.map((one) => `${synopsisOf(one)}\n${indented(one.command.about)}`).join("\n"),
    form.tail.trimEnd(),
  ];
  return `${parts.filter((part) => part !== "").join("\n\n")}\n`;
};
