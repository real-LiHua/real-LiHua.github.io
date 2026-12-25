import { DECL_KINDS, FORMAT_VERSION } from '../ir.ts';
import type { Decl, DeclKind, Event, Facts, Goal, GoalClosedBy, GoalFinal, Hyp, Message, Outside, Place, Root, Script, SorryUse, Span, Step } from '../ir.ts';

const KIND_SET: ReadonlySet<string> = new Set(DECL_KINDS);

type RawRecord = Record<string, unknown>;

const fail = (where: string, expected: string): never => {
  throw new Error(`Invalid facts JSON at ${where}: expected ${expected}.`);
},

 isObj = (v: unknown): v is RawRecord =>
  typeof v === "object" && v !== null && !Array.isArray(v),

 obj = (v: unknown, where: string): RawRecord => (isObj(v) ? v : fail(where, "an object")),

 str = (v: unknown, where: string): string =>
  typeof v === "string" ? v : fail(where, "a string"),

 optStr = (v: unknown, where: string): string | undefined =>
  v === null || v === undefined ? undefined : str(v, where),

 bool = (v: unknown, where: string): boolean =>
  typeof v === "boolean" ? v : fail(where, "a boolean"),

 int = (v: unknown, where: string): number =>
  typeof v === "number" && Number.isInteger(v) ? v : fail(where, "an integer"),

 optInt = (v: unknown, where: string): number | undefined =>
  v === null || v === undefined ? undefined : int(v, where),

 arr = (v: unknown, where: string): unknown[] =>
  Array.isArray(v) ? v : fail(where, "an array"),

 strArr = (v: unknown, where: string): string[] =>
  arr(v, where).map((item, i) => str(item, `${where}[${i}]`)),

 intArr = (v: unknown, where: string): number[] =>
  arr(v, where).map((item, i) => int(item, `${where}[${i}]`)),

 declKind = (v: unknown, where: string): DeclKind => {
  const s = str(v, where);
  if (!KIND_SET.has(s)) {fail(where, `one of ${DECL_KINDS.join(", ")}`);}
  switch (s) {
    case "theorem":
    case "axiom":
    case "def":
    case "opaque":
    case "inductive":
    case "constructor":
    case "recursor":
    case "quot": {
      return s;
    }
    default: {
      return fail(where, `one of ${DECL_KINDS.join(", ")}`);
    }
  }
},

 place = (v: unknown, where: string): Place => {
  const o = obj(v, where);
  return {
    column: int(o.column, `${where}.column`),
    line: int(o.line, `${where}.line`),
  };
},

 optPlace = (v: unknown, where: string): Place | undefined =>
  v === null || v === undefined ? undefined : place(v, where),

 span = (v: unknown, where: string): Span => {
  const o = obj(v, where);
  return {
    column: int(o.column, `${where}.column`),
    endColumn: int(o.endColumn, `${where}.endColumn`),
    endLine: int(o.endLine, `${where}.endLine`),
    line: int(o.line, `${where}.line`),
  };
},

 sorryUse = (v: unknown, where: string): SorryUse => {
  const o = obj(v, where),
   owner = optStr(o.in, `${where}.in`);
  return {
    at: optPlace(o.at, `${where}.at`),
    synthetic: bool(o.synthetic, `${where}.synthetic`),
    ...(owner === undefined ? {} : { in: owner }),
  };
},

 decl = (v: unknown, where: string): Decl => {
  const o = obj(v, where);
  return {
    doc: optStr(o.doc, `${where}.doc`),
    group: strArr(o.group, `${where}.group`),
    isUserDef: bool(o.isUserDef, `${where}.isUserDef`),
    kind: declKind(o.kind, `${where}.kind`),
    line: optInt(o.line, `${where}.line`),
    module: str(o.module, `${where}.module`),
    name: str(o.name, `${where}.name`),
    sorries: arr(o.sorries, `${where}.sorries`).map((item, i) =>
      sorryUse(item, `${where}.sorries[${i}]`),
    ),
    statement: str(o.statement, `${where}.statement`),
    userName: str(o.userName, `${where}.userName`),
    uses: strArr(o.uses, `${where}.uses`),
    visible: bool(o.visible, `${where}.visible`),
  };
},

 outside = (v: unknown, where: string): Outside => {
  const o = obj(v, where);
  return {
    axioms: strArr(o.axioms, `${where}.axioms`),
    home: str(o.home, `${where}.home`),
    kind: declKind(o.kind, `${where}.kind`),
    name: str(o.name, `${where}.name`),
  };
},

 hyp = (v: unknown, where: string): Hyp => {
  const o = obj(v, where);
  return {
    name: str(o.name, `${where}.name`),
    type: str(o.type, `${where}.type`),
    value: optStr(o.value, `${where}.value`),
  };
},

 goalFinal = (v: unknown, where: string): GoalFinal => {
  const s = str(v, where);
  if (s === "assigned" || s === "open" || s === "gone") {return s;}
  return fail(where, "assigned, open, or gone");
},

 goalClosedBy = (v: unknown, where: string): GoalClosedBy => {
  if (v === null || v === undefined) {return undefined;}
  const s = str(v, where);
  if (s === "proof" || s === "sorry" || s === "error") {return s;}
  return fail(where, "proof, sorry, error, or null");
},

 goal = (v: unknown, where: string): Goal => {
  const o = obj(v, where);
  return {
    closedBy: goalClosedBy(o.closedBy, `${where}.closedBy`),
    final: goalFinal(o.final, `${where}.final`),
    hyps: intArr(o.hyps, `${where}.hyps`),
    id: int(o.id, `${where}.id`),
    tag: optStr(o.tag, `${where}.tag`),
    target: str(o.target, `${where}.target`),
  };
},

 step = (v: unknown, where: string): Step => {
  const o = obj(v, where);
  return {
    id: int(o.id, `${where}.id`),
    kind: str(o.kind, `${where}.kind`),
    names: strArr(o.names, `${where}.names`),
    span: span(o.span, `${where}.span`),
    text: str(o.text, `${where}.text`),
  };
},

 reachEntry = (v: unknown, where: string): [number, number[]] => {
  const pair = arr(v, where);
  if (pair.length !== 2) {fail(where, "a [goalId, goalId[]] pair");}
  return [int(pair[0], `${where}[0]`), intArr(pair[1], `${where}[1]`)];
},

 event = (v: unknown, where: string): Event => {
  const o = obj(v, where);
  return {
    after: intArr(o.after, `${where}.after`),
    assigned: intArr(o.assigned, `${where}.assigned`),
    before: intArr(o.before, `${where}.before`),
    children: arr(o.children, `${where}.children`).map((item, i) =>
      event(item, `${where}.children[${i}]`),
    ),
    declared: intArr(o.declared, `${where}.declared`),
    reach: arr(o.reach, `${where}.reach`).map((item, i) =>
      reachEntry(item, `${where}.reach[${i}]`),
    ),
    step: int(o.step, `${where}.step`),
  };
},

 root = (v: unknown, where: string): Root => {
  const o = obj(v, where),
   w = str(o.where, `${where}.where`);
  if (w === "body" || w === "term" || w === "termination") {
    return {
      goal: int(o.goal, `${where}.goal`),
      where: w,
    };
  }
  return fail(`${where}.where`, "body, term, or termination");
},

 script = (v: unknown, where: string): Script => {
  const o = obj(v, where),
   partial =
    o.partial === undefined || o.partial === null ? false : bool(o.partial, `${where}.partial`);
  return {
    bodyText: str(o.bodyText, `${where}.bodyText`),
    events: arr(o.events, `${where}.events`).map((item, i) => event(item, `${where}.events[${i}]`)),
    goals: arr(o.goals, `${where}.goals`).map((item, i) => goal(item, `${where}.goals[${i}]`)),
    hyps: arr(o.hyps, `${where}.hyps`).map((item, i) => hyp(item, `${where}.hyps[${i}]`)),
    partial,
    roots: arr(o.roots, `${where}.roots`).map((item, i) => root(item, `${where}.roots[${i}]`)),
    steps: arr(o.steps, `${where}.steps`).map((item, i) => step(item, `${where}.steps[${i}]`)),
  };
},

 message = (v: unknown, where: string): Message => {
  const o = obj(v, where),
   sev = str(o.severity, `${where}.severity`);
  if (sev === "error" || sev === "warning") {
    return {
      at: place(o.at, `${where}.at`),
      severity: sev,
      text: str(o.text, `${where}.text`),
    };
  }
  return fail(`${where}.severity`, "error or warning");
};

export function readFacts(raw: unknown): Facts {
  const o = obj(raw, "root");
  if (o.format !== FORMAT_VERSION) {fail("format", `${FORMAT_VERSION}`);}
  return {
    axioms: strArr(o.axioms, "axioms"),
    decls: arr(o.decls, "decls").map((item, i) => decl(item, `decls[${i}]`)),
    file: str(o.file, "file"),
    format: FORMAT_VERSION,
    lean: str(o.lean, "lean"),
    messages: arr(o.messages, "messages").map((item, i) => message(item, `messages[${i}]`)),
    module: str(o.module, "module"),
    outside: arr(o.outside, "outside").map((item, i) => outside(item, `outside[${i}]`)),
    package: optStr(o.package, "package"),
    script: o.script === null || o.script === undefined ? undefined : script(o.script, "script"),
    target: str(o.target, "target"),
    targetSpan: span(o.targetSpan, "targetSpan"),
  };
}

export function parseFacts(text: string): Facts {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `Cannot parse facts JSON: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  return readFacts(parsed);
}
