import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { configText } from "../backends/cfg.ts";
import { readConfig } from "../frontends/config.ts";
import { readChecks } from '../frontends/spec.ts';
import type { Checks } from '../frontends/spec.ts';

const here = import.meta.dirname,
 skip = !process.env.TLA2TOOLS && "set TLA2TOOLS to the path of tla2tools.jar to run TLC",
 CONFIGS = 4000,
 SEED = 1,
 KEYWORDS =
  "CONSTANT CONSTANTS CONSTRAINT CONSTRAINTS ACTION_CONSTRAINT ACTION_CONSTRAINTS INVARIANT INVARIANTS PROPERTY PROPERTIES INIT NEXT SPECIFICATION VIEW SYMMETRY TYPE TYPE_CONSTRAINT CHECK_DEADLOCK".split(
    " ",
  ),
 ONE_NAME = new Set(["INIT", "NEXT", "SPECIFICATION", "VIEW", "SYMMETRY", "TYPE", "TYPE_CONSTRAINT"]),
 NAMES = [
  "Init",
  "Next",
  "Spec",
  "Inv",
  "TypeOK",
  "Live",
  "V",
  "x1",
  "_a",
  "INIT2",
  "Next_INIT",
],
 VALUES = [
  "0",
  "7",
  "TRUE",
  "m1",
  '"a b"',
  '"INVARIANT (* x"',
  String.raw`"\\* y *)"`,
  String.raw`"\""`,
  "{}",
  "{1, 2}",
  '{"p", "q"}',
  "{m1, m2}",
],
 SPACES = [" ", " ", "\t", "  "],
 BREAKS = ["\n", "\n", "\r\n", "\r", "\n\n"],
 GAPS = [...SPACES, ...BREAKS, ""],
 ODD_SPACES = ["", "\u00A0", "\u2028", "\u2029", "\u0085"],
 COMMENTS = [
  "\\* CHECK_DEADLOCK FALSE\n",
  "\\* CHECK_DEADLOCK FALSE\r",
  "\\* CHECK_DEADLOCK FALSE\r\n",
  "(* CHECK_DEADLOCK FALSE *)",
  "(* (* INVARIANT Hidden *) CHECK_DEADLOCK FALSE *)",
  "(**)",
  '(* " *)',
],
 INSERTS = [
  "(* CHECK_DEADLOCK FALSE",
  "*)",
  '"open',
  ",",
  "=",
  "<-",
  "{",
  "1",
  "foo",
  "invariant",
  "ALIAS",
  "POSTCONDITION",
  "\\",
  String.raw`"a\qb"`,
],
 NAME = /^\w*[A-Za-z]\w*$/,
 MODEL = [
  "CONSTANT",
  "CONSTRAINT",
  "ACTION_CONSTRAINT",
  "INIT",
  "NEXT",
  "SPECIFICATION",
  "VIEW",
  "SYMMETRY",
  "TYPE",
  "TYPE_CONSTRAINT",
];

type Reading = Record<string, unknown>;

const isRecord = (v: unknown): v is Reading =>
  typeof v === "object" && v !== null && !Array.isArray(v),

 tableOf = (reading: Reading) => {
  if (!isRecord(reading.table)) {throw new Error(`TLC printed no table: ${JSON.stringify(reading)}`);}
  return reading.table;
};

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6D_2B_79_F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function generate(random: () => number) {
  const int = (n: number) => Math.floor(random() * n),
   pick = <T>(list: T[]) => list[int(list.length)],
   section = (key: string) => {
    const out = [{ gap: pick(BREAKS), text: key }],
     add = (text: string) => out.push({ gap: pick(SPACES), text });
    if (key === "CHECK_DEADLOCK") {add(pick(["TRUE", "FALSE"]));}
    else if (ONE_NAME.has(key)) {add(pick(NAMES));}
    else if (key.startsWith("CONSTANT")) {for (let n = 1 + int(2); n--;) {
        const form = pick(["=", "<-", "<-[M]"]);
        add(pick(["N", "K", "S"]));
        add(form.slice(0, 2));
        if (form === "<-[M]") {add("[M]");}
        add(form === "=" ? pick(VALUES) : pick(NAMES));
      }}
    else
      {for (let n = 1 + int(3); n--;) {add(pick(NAMES));}}
    return out;
  },
   tokens = [];
  for (const key of pick([["SPECIFICATION"], ["INIT", "NEXT"]])) {tokens.push(...section(key));}
  for (let n = int(4); n--;) {tokens.splice(pick([0, tokens.length]), 0, ...section(pick(KEYWORDS)));}
  for (let n = int(3); n--;)
    {tokens.splice(int(tokens.length + 1), 0, { gap: pick(GAPS), text: pick(COMMENTS) });}
  const mutations = int(4);
  for (let n = mutations; n--;) {
    const kind = pick(["typo", "case", "space", "insert", "drop", "section"]),
     t = tokens[int(tokens.length)],
     at = int(tokens.length + 1);
    if (kind === "typo") {
      const k = int(t.text.length);
      t.text =
        t.text.slice(0, k) +
        pick(["", "E", "_", "0", ",", t.text[k] + t.text[k]]) +
        t.text.slice(k + 1);
    } else if (kind === "case")
      {t.text = pick([t.text.toLowerCase(), t.text[0] + t.text.slice(1).toLowerCase()]);}
    else if (kind === "space") {t.gap = pick(ODD_SPACES);}
    else if (kind === "insert")
      {tokens.splice(at, 0, { gap: pick(GAPS), text: pick(pick([INSERTS, KEYWORDS])) });}
    else if (kind === "drop" && tokens.length > 1) {tokens.splice(at % tokens.length, 1);}
    else if (kind === "section") {tokens.splice(at, 0, ...section(pick(KEYWORDS)));}
  }
  let text = "";
  for (const t of tokens) {text += t.gap + t.text;}
  return { mutated: mutations > 0, text: `${text}\n` };
}

function readInTlc(files: string[], jar: string) {
  const r = spawnSync(
    process.env.JAVA || "java",
    ["-cp", jar, path.join(here, "ConfigOracle.java")],
    { encoding: "utf8", input: `${files.join("\n")}\n`, maxBuffer: 1 << 30 },
  );
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  const lines = r.stdout.split("\n"),
   readings = new Map<string, Reading>();
  for (let i = 0; i < files.length; i++) {
    const reading: unknown = JSON.parse(lines[i]);
    if (!isRecord(reading)) {throw new Error(`TLC printed ${lines[i]}`);}
    readings.set(files[i], reading);
  }
  return readings;
}

function passesTlcStartChecks(reading: Reading) {
  if (reading.error) {return false;}
  const table = tableOf(reading);
  for (const key of ["INVARIANT", "PROPERTY", "CONSTRAINT", "ACTION_CONSTRAINT"]) {
    const names: unknown = table[key];
    if (!Array.isArray(names)) {throw new TypeError(`TLC printed no list for ${key}.`);}
    for (const name of names) {if (!NAME.test(String(name))) {return false;}}
  }
  for (const key of ["INIT", "NEXT", "SPECIFICATION", "VIEW", "SYMMETRY"])
    {if (table[key] && !NAME.test(String(table[key]))) {return false;}}
  return table.SPECIFICATION ? !table.INIT && !table.NEXT : Boolean(table.INIT);
}

function model(reading: Reading | undefined) {
  if (!reading || reading.error) {return reading;}
  const { overrides, modConstants, modOverrides } = reading,
   table = tableOf(reading),
   out: Reading = { modConstants, modOverrides, overrides };
  for (const key of MODEL) {out[key] = table[key];}
  return out;
}

test(
  `${CONFIGS} configs from seed ${SEED} read in the skill as in TLC, or stop before TLC runs`,
  { skip },
  (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "statechart-config-fuzz-"));
    t.after(() => fs.rmSync(dir, { recursive: true }));
    const random = mulberry32(SEED),
     cases: {
      i: number;
      text: string;
      mutated: boolean;
      skill: Checks | Error;
      file: string;
      written: string;
    }[] = [],
     files: string[] = [];
    for (let i = 0; i < CONFIGS; i++) {
      const { text, mutated } = generate(random),
       file = path.join(dir, `${i}.cfg`);
      fs.writeFileSync(file, text);
      files.push(file);
      const written = path.join(dir, `${i}-written.cfg`);
      let skill: Checks | Error;
      try {
        skill = readChecks({ config: readConfig({ file, text }), configFile: file });
        fs.writeFileSync(written, configText(skill.written, []));
        files.push(written);
      } catch (error) {
        if (!(error instanceof Error)) {throw error;}
        skill = error;
      }
      cases.push({ file, i, mutated, skill, text, written });
    }
    const tlc = readInTlc(files, String(process.env.TLA2TOOLS));
    for (const { i, text, mutated, skill, file, written } of cases) {
      const want = tlc.get(file);
      assert.ok(want, `TLC printed nothing for config ${i}`);
      const where = `config ${i} of seed ${SEED}: ${JSON.stringify(text)}\nTLC reads ${JSON.stringify(want)}`;
      if (skill instanceof Error) {
        if (skill.message.startsWith("TLC refuses"))
          {assert.ok(!passesTlcStartChecks(want), `The skill says TLC refuses ${where}`);}
        else
          {assert.ok(
            mutated && skill.message.startsWith("The command cannot read"),
            `${skill.message}\n${where}`,
          );}
        continue;
      }
      assert.ok(passesTlcStartChecks(want), `The skill reads ${where}`);
      assert.deepEqual(
        {
          deadlock: skill.deadlock,
          invariants: skill.invariants,
          model: model(tlc.get(written)),
          properties: skill.properties,
        },
        {
          deadlock: want.deadlock,
          invariants: tableOf(want).INVARIANT,
          model: model(want),
          properties: tableOf(want).PROPERTY,
        },
        where,
      );
    }
  },
);
