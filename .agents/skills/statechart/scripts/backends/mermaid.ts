import { append, byText, tupleKey } from '../ir.ts';
import type { Chart, ChartState, Region } from '../ir.ts';

const BLANK = /\p{White_Space}/u,
 C4 = /C4(?=Container|Component|Dynamic|Deployment)/g,
 DIRECTION = /(direction)\s+(?=LR|RL|TB|BT)/gi,
 DOUBLE_BRACKET = /\[(?=\[)/g,
 HAZARD =
  /:(?=:|$|\S*#)|\\(?=n)|%(?=%)|<(?=[\p{L}/!?])|_(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])_/giu,
 SAFE = /^[\p{L}\p{N} !'()+,\-./=?[\]"_|@{}:\\^%<>]$/u,
 UNDRAWN = /[\0\u0080-\u009F]/,
 REWRITTEN = ["ﬂ°", "¶ß"],
 MARKER = /(?<=marker-end=)"/g,
 firstOf = new Map<number, number>();
for (const pair of REWRITTEN) {
  const [first, second] = [...pair].map((c) => c.codePointAt(0) ?? 0);
  firstOf.set(second, first);
}
const BLANKED = 1,
 CODED = 3,
 DROPPED = 2,
 JOINS = 4,
 KEPT = 0,
 kindOf = (n: number) => {
  const c = String.fromCodePoint(n),
   kind =
    c === " "
      ? KEPT
      : BLANK.test(c)
        ? BLANKED
        : UNDRAWN.test(c)
          ? DROPPED
          : SAFE.test(c)
            ? KEPT
            : CODED;
  return firstOf.has(n) ? kind | JOINS : kind;
},
 ASCII = Uint8Array.from({ length: 128 }, (_, n) => kindOf(n)),
 wide = new Map<number, number>(),
 kindAt = (n: number) => {
  if (n < 128) {return ASCII[n];}
  let kind = wide.get(n);
  if (kind === undefined) {wide.set(n, (kind = kindOf(n)));}
  return kind;
},
 encode = (s: string, ref: (n: number) => string) => {
  let out = "",
   run = 0,
   last = -1;
  for (let i = 0; i < s.length;) {
    let n = s.charCodeAt(i),
     width = 1;
    if (n >= 0xD8_00 && n <= 0xDF_FF) {
      const low = s.charCodeAt(i + 1);
      if (n <= 0xDB_FF && low >= 0xDC_00 && low <= 0xDF_FF) {
        n = 0x1_00_00 + ((n - 0xD8_00) << 10) + (low - 0xDC_00);
        width = 2;
      } else {n = 0xFF_FD;}
    }
    let kind = kindAt(n);
    if (kind === DROPPED) {
      out += s.slice(run, i);
      run = i + width;
    } else {
      const joined = kind >= JOINS && firstOf.get(n) === last;
      kind &= ~JOINS;
      if (joined || kind !== KEPT) {
        out += s.slice(run, i);
        if (joined) {out += ref(0x20_60);}
        if (kind === KEPT) {run = i;}
        else {
          out += kind === BLANKED ? " " : ref(n);
          run = i + width;
        }
      }
      last = n;
    }
    i += width;
  }
  return out + s.slice(run);
},
 code = (s: string, ref: (n: number) => string) =>
  encode(s, ref)
    .replaceAll(MARKER, `${ref(0x20_60)}"`)
    .replaceAll(HAZARD, (c) => ref(c.charCodeAt(0))),
 esc = (s: string, quoted = false) => {
  const plain = code(s, (n) => `#${n};`),
   out = quoted ? plain.replaceAll('"', "#34;") : plain;
  if (!out.trim()) {return "#32;";}
  const turned = out.replaceAll(DIRECTION, "$1#32;"),
   opened = turned.includes("[[") ? turned.replaceAll(DOUBLE_BRACKET, "#91;") : turned;
  return opened.includes("C4") ? opened.replaceAll(C4, "C#52;") : opened;
},

 or = (names: Iterable<string>) => [...names].sort(byText).join(" or ");

interface Edge { from: string[]; start: boolean; to: string[]; label: string | undefined }

const within = (parent: string[], path: string[]) =>
  path.length >= parent.length && parent.every((p, i) => path[i] === p),
 wayIn = (e: Edge) => tupleKey([e.start, e.from]);

export function drawnEdges(r: Region): Edge[] {
  let out: Edge[] = [];
  for (const s of r.states)
    {if (s.start) {out.push({ from: [], label: undefined, start: true, to: s.path });}}
  for (const s of r.steps)
    {out.push({
      from: s.from,
      label: s.label + (s.when ? ` [${s.when}]` : ""),
      start: false,
      to: s.to,
    });}
  const parents = new Map<string, string[]>();
  for (const s of r.states)
    {for (let i = 1; i < s.path.length; i++) {
      const prefix = s.path.slice(0, i);
      parents.set(tupleKey(prefix), prefix);
    }}
  for (const parent of [...parents.values()].sort((a, b) => a.length - b.length)) {
    const into = out.filter(
      (e) => e.to.length > parent.length && within(parent, e.to) && !within(parent, e.from),
    );
    if (into.length === 0 || into.some((e) => wayIn(e) !== wayIn(into[0]))) {continue;}
    const one = into.length === 1,
     at = out.indexOf(into[0]);
    out = out.filter((e) => !into.includes(e));
    out.splice(
      at,
      0,
      { ...into[0], label: one ? into[0].label : undefined, to: parent },
      ...into.map((e) => ({
        from: parent,
        label: one ? undefined : e.label,
        start: true,
        to: e.to,
      })),
    );
  }
  return out;
}

const MARK_STYLES = {
  breaks: "fill:#ffecee,stroke:#e72e3b,stroke-width:2.5px,color:#cd2834",
  mayBreak: "fill:#fff3e6,stroke:#e8730c,stroke-width:2.5px,color:#b85a06",
};

export function mermaidLines(chart: Chart) {
  let next = 0;
  const marks: string[] = [],
   used = new Set<string>(),
   rules = { breaks: new Set<string>(), mayBreak: new Set<string>() },
   region = (r: Region) => {
    const out: string[] = [],
     topIds = new Map<string, string>(),
     nestedIds = new Map<string, string>(),
     id = (path: string[]) => {
      const top = path.length === 1,
       named = top ? topIds : nestedIds,
       k = top ? path[0] : tupleKey(path);
      let s = named.get(k);
      if (s === undefined) {named.set(k, (s = `s${next++}`));}
      return s;
    },
     known = new Map<string[], string>(),
     idOf = (path: string[]) => {
      let s = known.get(path);
      if (s === undefined) {known.set(path, (s = id(path)));}
      return s;
    },
     drawn = drawnEdges(r),
     line = (e: Edge, indent: string) =>
      `${indent}${e.start ? "[*]" : idOf(e.from)} --> ${idOf(e.to)}${e.label === undefined ? "" : `: ${esc(e.label)}`}`,
     tree = (prefix: string[], indent: string, below: ChartState[]) => {
      const heads = new Map<string, ChartState[]>();
      for (const s of below) {append(heads, s.path[prefix.length], s);}
      for (const [head, under] of heads) {
        const path = [...prefix, head];
        let leaf: ChartState | undefined;
        const inner: ChartState[] = [];
        for (const s of under)
          {if (s.path.length > path.length) {inner.push(s);}
          else {leaf = s;}}
        if (inner.length > 0) {
          out.push(`${indent}state "${esc(head, true)}" as ${id(path)} {`);
          tree(path, `${indent  }  `, inner);
          const key = tupleKey(path);
          for (const e of drawn)
            {if (e.start && tupleKey(e.from) === key) {out.push(line(e, `${indent}  `));}}
          out.push(`${indent}}`);
        } else if (leaf) {
          const sid = idOf(leaf.path);
          out.push(`${indent}${sid}: ${esc(head)}`);
          let mark: "breaks" | "mayBreak" | undefined =
            leaf.breaks.length > 0 && !leaf.works ? "mayBreak" : undefined;
          if (mark) {for (const b of leaf.breaks) {if (b.always) {mark = "breaks";}}}
          if (mark) {for (const b of leaf.breaks) {rules[mark].add(b.rule.name);}}
          const trail = [leaf.lead && "bugPath", leaf.repeats && "repeats"],
           color = leaf.group === undefined ? undefined : chart.colors[String(leaf.group)];
          for (const cls of [color, mark, ...trail])
            {if (cls) {
              used.add(cls);
              marks.push(`  class ${sid} ${cls}`);
            }}
        }
      }
    };
    tree([], "  ", r.states);
    for (const e of drawn) {if (!e.start || e.from.length === 0) {out.push(line(e, "  "));}}
    return out;
  };
  let body: string[];
  if (chart.regions.length > 1) {
    body = [`  state "At the same time" as all {`];
    for (const [i, r] of chart.regions.entries()) {
      if (i) {body.push("    --");}
      body.push(`    state "${esc(r.name, true)}" as r${i} {`);
      for (const line of region(r)) {body.push(`    ${line}`);}
      body.push("    }");
    }
    body.push("  }");
  } else {body = region(chart.regions[0]);}
  const legend: string[][] = [];
  for (const entry of [
    ...Object.entries(chart.colors),
    [`Breaks ${or(rules.breaks)}`, "breaks"],
    [`Breaks ${or(rules.mayBreak)} in some cases`, "mayBreak"],
    [`Path to the ${or(chart.paths)} bug`, "bugPath"],
    [`Repeats forever, so ${or(chart.loops)} breaks`, "repeats"],
  ])
    {if (used.has(entry[1])) {legend.push(entry);}}
  const lines: string[] = [],
   title = chart.title && code(chart.title, (n) => `ﬂ°°${n}¶ß`).replaceAll("<", "ﬂ°°60¶ß");
  if (title) {lines.push("---", `title: ${JSON.stringify(title)}`, "---");}
  lines.push("stateDiagram-v2");
  if (chart.regions.length > 1) {lines.push("  direction LR");}
  if (legend.length > 0) {
    lines.push(`  state "Legend" as legend {`);
    for (const [i, [text]] of legend.entries()) {lines.push(`    lg${i}: ${esc(text)}`);}
    lines.push("  }");
    for (const [i, [, cls]] of legend.entries()) {lines.push(`  class lg${i} ${cls}`);}
  }
  for (const line of body) {lines.push(line);}
  for (const [cls, style] of Object.entries(MARK_STYLES))
    {if (used.has(cls)) {lines.push(`  classDef ${cls} ${style}`);}}
  for (const line of marks) {lines.push(line);}
  return lines;
}

export const mermaid = (chart: Chart) => mermaidLines(chart).join("\n");
