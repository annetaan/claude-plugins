type Expression = { readonly id: number } & (
  | { readonly kind: "bool" | "int" | "str" }
  | { readonly kind: "name" }
  | { readonly kind: "app"; readonly opcode: string; readonly args: readonly Expression[] }
  | { readonly kind: "let"; readonly opdef: Definition; readonly expr: Expression }
  | {
      readonly kind: "lambda";
      readonly params: readonly { readonly id: number }[];
      readonly expr: Expression;
    }
);

type Definition = {
  readonly kind: "def";
  readonly id: number;
  readonly name: string;
  readonly qualifier: string;
  readonly expr: Expression;
};

type Declaration =
  | Definition
  | {
      readonly kind: "var" | "const" | "assume" | "typedef" | "import" | "export" | "instance";
    };

type Meant =
  | Definition
  | {
      readonly kind: "param" | "var" | "const" | "assume" | "typedef";
      readonly id: number;
    };

type Table = Readonly<Record<string, Meant>>;

export type Model = {
  readonly modules: readonly { readonly declarations: readonly Declaration[] }[];
  readonly table: Table;
};

export type GuardedRoll = { readonly action: string; readonly roll: string };

type Ids = ReadonlySet<number>;

const reads = (expression: Expression, rolls: Ids, table: Table): boolean => {
  const meant = table[expression.id];
  if (meant !== undefined && rolls.has(meant.id)) {
    return true;
  }
  switch (expression.kind) {
    case "bool":
    case "int":
    case "str":
    case "name":
      return false;
    case "app":
      return expression.args.some((arg) => reads(arg, rolls, table));
    case "lambda":
      return reads(expression.expr, rolls, table);
    case "let":
      return reads(expression.expr, rollsAfter(expression.opdef, rolls, table), table);
  }
};

const rollsAfter = ({ id, expr }: Definition, rolls: Ids, table: Table): Ids =>
  reads(expr, rolls, table) ? new Set([...rolls, id]) : rolls;

type Scope = { readonly rolls: Ids; readonly bound: ReadonlyMap<number, Closure> };

type Closure = { readonly expr: Expression; readonly scope: Scope };

const scopeOf = (rolls: readonly number[]): Scope => ({ rolls: new Set(rolls), bound: new Map() });

const actionMeant = (expression: Expression, scope: Scope, table: Table): Closure | undefined => {
  const meant = table[expression.id];
  if (meant === undefined) {
    return undefined;
  }
  return (
    scope.bound.get(meant.id) ??
    (meant.kind === "def" && meant.qualifier === "action"
      ? { expr: meant.expr, scope: scopeOf([]) }
      : undefined)
  );
};

const readsRoll = ({ expr, scope }: Closure, table: Table): boolean =>
  reads(expr, scope.rolls, table);

const guards = ({ expr, scope }: Closure, args: readonly Closure[], table: Table): boolean => {
  if (expr.kind === "let") {
    const { opdef } = expr;
    if (opdef.qualifier === "nondet" && reads(opdef.expr, scope.rolls, table)) {
      return true;
    }
    const inner: Scope = {
      rolls: rollsAfter(opdef, scope.rolls, table),
      bound:
        opdef.qualifier === "action"
          ? new Map([...scope.bound, [opdef.id, { expr: opdef.expr, scope }]])
          : scope.bound,
    };
    return guards({ expr: expr.expr, scope: inner }, args, table);
  }
  if (expr.kind === "lambda") {
    const passed = expr.params.flatMap(({ id }, index) => {
      const arg = args[index];
      return arg === undefined ? [] : [{ id, arg }];
    });
    const inner: Scope = {
      rolls: new Set([
        ...scope.rolls,
        ...passed.filter(({ arg }) => readsRoll(arg, table)).map(({ id }) => id),
      ]),
      bound: new Map([...scope.bound, ...passed.map(({ id, arg }) => [id, arg] as const)]),
    };
    return guards({ expr: expr.expr, scope: inner }, [], table);
  }
  const action = actionMeant(expr, scope, table);
  if (action !== undefined) {
    const given = expr.kind === "app" ? expr.args.map((arg) => ({ expr: arg, scope })) : args;
    return guards(action, given, table);
  }
  if (args.some((arg) => readsRoll(arg, table))) {
    return true;
  }
  if (expr.kind === "app") {
    switch (expr.opcode) {
      case "assign":
        return false;
      case "actionAll":
      case "actionAny":
      case "ite":
      case "matchVariant":
        return expr.args.some((arg) => guards({ expr: arg, scope }, [], table));
    }
  }
  return reads(expr, scope.rolls, table);
};

const isRoll = ({ qualifier, expr }: Definition): boolean => {
  if (qualifier !== "nondet" || expr.kind !== "app" || expr.opcode !== "oneOf") {
    return false;
  }
  const drawnFrom = expr.args[0];
  return drawnFrom?.kind === "app" && drawnFrom.opcode === "to";
};

const guardedIn = (expression: Expression, table: Table): readonly string[] => {
  switch (expression.kind) {
    case "bool":
    case "int":
    case "str":
    case "name":
      return [];
    case "app":
      return expression.args.flatMap((arg) => guardedIn(arg, table));
    case "lambda":
      return guardedIn(expression.expr, table);
    case "let": {
      const { opdef, expr } = expression;
      return [
        ...(isRoll(opdef) && guards({ expr, scope: scopeOf([opdef.id]) }, [], table)
          ? [opdef.name]
          : []),
        ...guardedIn(opdef.expr, table),
        ...guardedIn(expr, table),
      ];
    }
  }
};

export const guardedRolls = ({ modules, table }: Model): readonly GuardedRoll[] =>
  modules
    .flatMap(({ declarations }) => declarations)
    .filter((declaration) => declaration.kind === "def")
    .flatMap(({ name, expr }) => guardedIn(expr, table).map((roll) => ({ action: name, roll })));
