import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFacts } from "../lean/frontends/facts.ts";
import { FORMAT_VERSION, SUPPORTED_LEAN } from '../lean/ir.ts';
import type { Decl, Facts, Outside } from '../lean/ir.ts';
import { budgetLemmas } from "../lean/passes/budget.ts";
import { checkAxioms } from "../lean/passes/check.ts";
import { contract } from "../lean/passes/contract.ts";
import { reduceLemmas } from "../lean/passes/reduce.ts";
import { analyzeTrust } from "../lean/passes/trust.ts";
import { compileLean } from "../lean/pipeline.ts";
import { assertSupportedLean, miseLeanTool, parseLeanToolchain } from "../lean/toolchain.ts";

const makeDecl = (name: string, overrides: Partial<Decl> = {}): Decl => ({
  doc: undefined,
  group: [name],
  isUserDef: false,
  kind: "theorem",
  line: 1,
  module: "M",
  name,
  sorries: [],
  statement: "True",
  userName: name,
  uses: [],
  visible: true,
  ...overrides,
}),

 makeFacts = (input: {
  target: string;
  axioms?: string[];
  decls: Decl[];
  outside?: Outside[];
}): Facts => ({
  axioms: input.axioms ?? [],
  decls: input.decls,
  file: "M.lean",
  format: FORMAT_VERSION,
  lean: SUPPORTED_LEAN,
  messages: [],
  module: "M",
  outside: input.outside ?? [],
  package: "pkg",
  script: undefined,
  target: input.target,
  targetSpan: { column: 0, endColumn: 10, endLine: 1, line: 1 },
});

test("contract bridges compiler auxiliaries solidly and user defs with dotted edges", () => {
  const facts = makeFacts({
    axioms: ["Classical.choice", "propext"],
    decls: [
      makeDecl("M.top", { uses: ["M.top._proof_1", "M.myDef"] }),
      makeDecl("M.top._proof_1", {
        isUserDef: false,
        uses: ["M.fromProof", "Classical.propDecidable"],
        visible: false,
      }),
      makeDecl("M.myDef", {
        isUserDef: true,
        kind: "def",
        uses: ["M.fromDef"],
        visible: false,
      }),
      makeDecl("M.fromProof"),
      makeDecl("M.fromDef"),
    ],
    outside: [
      {
        axioms: ["Classical.choice", "propext"],
        home: "Init.Classical",
        kind: "def",
        name: "Classical.propDecidable",
      },
    ],
    target: "M.top",
  }),

   graph = contract(facts);
  checkAxioms({ facts, graph });
  const top = graph.lemmas.get("M.top");
  assert.ok(top);
  assert.deepEqual(top.to, [
    { name: "M.fromDef", through: "definition" },
    { name: "M.fromProof", through: "proof" },
  ]);
  assert.deepEqual(top.axioms, ["Classical.choice", "propext"]);
});

test("contract bridges cycles among hidden inductives and constructors without looping", () => {
  const facts = makeFacts({
    decls: [
      makeDecl("M.top", { uses: ["M.Tree"] }),
      makeDecl("M.Tree", {
        isUserDef: true,
        kind: "inductive",
        uses: ["M.Tree.node"],
        visible: false,
      }),
      makeDecl("M.Tree.node", {
        isUserDef: false,
        kind: "constructor",
        uses: ["M.Tree", "M.leafLemma"],
        visible: false,
      }),
      makeDecl("M.leafLemma"),
    ],
    target: "M.top",
  }),

   graph = contract(facts);
  assert.deepEqual(graph.lemmas.get("M.top")?.to, [{ name: "M.leafLemma", through: "definition" }]);
});

test("contract rejects theorem-to-theorem cycles", () => {
  const facts = makeFacts({
    decls: [makeDecl("M.a", { uses: ["M.b"] }), makeDecl("M.b", { uses: ["M.a"] })],
    target: "M.a",
  });
  assert.throws(() => contract(facts), /Cycle in visible lemma graph/);
});

test("trust distinguishes sorry, synthetic error, native axioms, custom axioms, and standard axioms", () => {
  const facts = makeFacts({
    axioms: ["propext", "sorryAx", "Lean.ofReduceBool", "M.top._native.decide.ax_1", "M.customAx"],
    decls: [
      makeDecl("M.top", {
        uses: ["M.hasSorry", "M.hasErr", "M.top._native.decide.ax_1", "M.customAx", "propext"],
      }),
      makeDecl("M.hasSorry", {
        sorries: [{ at: { column: 4, line: 12 }, synthetic: false }],
        uses: ["sorryAx"],
      }),
      makeDecl("M.hasErr", {
        sorries: [{ at: { column: 2, line: 20 }, synthetic: true }],
        uses: ["sorryAx"],
      }),
      makeDecl("M.top._native.decide.ax_1", {
        kind: "axiom",
        uses: ["Lean.ofReduceBool"],
      }),
      makeDecl("M.customAx", { kind: "axiom" }),
    ],
    outside: [
      { axioms: ["propext"], home: "Init.Core", kind: "axiom", name: "propext" },
      { axioms: ["sorryAx"], home: "Init.Prelude", kind: "axiom", name: "sorryAx" },
      {
        axioms: ["Lean.ofReduceBool"],
        home: "Init.Data.Bool",
        kind: "axiom",
        name: "Lean.ofReduceBool",
      },
    ],
    target: "M.top",
  }),

   graph = contract(facts);
  checkAxioms({ facts, graph });
  const trust = analyzeTrust(graph),
   kinds = trust.paths.map((p) => p.doubt.kind).sort();
  assert.deepEqual(kinds, ["axiom", "error", "native", "native", "sorry"]);
  assert.equal(
    trust.paths.some((p) => p.doubt.kind === "axiom" && p.doubt.name === "propext"),
    false,
  );
});

test("reduce removes same-through transitive edges while preserving doubt paths and cross-kind edges", () => {
  const facts = makeFacts({
    axioms: ["M.badAx"],
    decls: [
      makeDecl("M.top", { uses: ["M.a", "M.b", "M.bad", "M.dDef", "M.mid"] }),
      makeDecl("M.a", { uses: ["M.b"] }),
      makeDecl("M.b", { uses: ["M.c"] }),
      makeDecl("M.c"),
      makeDecl("M.dDef", { isUserDef: true, kind: "def", uses: ["M.c"], visible: false }),
      makeDecl("M.mid", { uses: ["M.bad"] }),
      makeDecl("M.bad", { uses: ["M.badAx"] }),
      makeDecl("M.badAx", { kind: "axiom" }),
    ],
    target: "M.top",
  }),

   graph = contract(facts),
   trust = analyzeTrust(graph),
   reduced = reduceLemmas({ graph, trust });

  assert.equal(reduced.reducedEdges, 1);
  const topEdges = reduced.lemmas.get("M.top")?.to ?? [];
  assert.equal(
    topEdges.some((e) => e.name === "M.b"),
    false,
  );
  assert.equal(
    topEdges.some((e) => e.name === "M.bad"),
    true,
  );
  assert.equal(
    topEdges.some((e) => e.name === "M.c" && e.through === "definition"),
    true,
  );
});

test("budgetLemmas keeps target and all doubt paths even past the limit and counts cut children", () => {
  const decls: Decl[] = [
    makeDecl("M.top", { uses: ["M.d1", "M.c1", "M.c2", "M.c3", "M.c4"] }),
    makeDecl("M.d1", { uses: ["M.d2"] }),
    makeDecl("M.d2", { uses: ["M.badAx"] }),
    makeDecl("M.badAx", { kind: "axiom" }),
    makeDecl("M.c1"),
    makeDecl("M.c2"),
    makeDecl("M.c3"),
    makeDecl("M.c4"),
  ],
   facts = makeFacts({ axioms: ["M.badAx"], decls, target: "M.top" }),
   graph = contract(facts),
   trust = analyzeTrust(graph),
   budgeted = budgetLemmas({ graph, limit: 5, trust });

  assert.ok(budgeted.kept.has("M.top"));
  assert.ok(budgeted.kept.has("M.d1"));
  assert.ok(budgeted.kept.has("M.d2"));
  assert.ok(budgeted.kept.has("M.badAx"));
  assert.equal(budgeted.kept.size, 5);
  assert.equal(budgeted.cut, 3);
  assert.equal(budgeted.hidden.get("M.top"), 3);

  const sharedDoubtDecls: Decl[] = [
    makeDecl("M.top", { uses: ["M.s1", "M.c1", "M.c2", "M.c3", "M.z1"] }),
    makeDecl("M.s1", {
      sorries: [{ at: { column: 2, line: 10 }, synthetic: false }],
      uses: ["sorryAx"],
    }),
    makeDecl("M.z1", { uses: ["M.s2"] }),
    makeDecl("M.s2", {
      sorries: [{ at: { column: 2, line: 10 }, synthetic: false }],
      uses: ["sorryAx"],
    }),
    makeDecl("M.c1"),
    makeDecl("M.c2"),
    makeDecl("M.c3"),
  ],
   sharedFacts = makeFacts({
    axioms: ["sorryAx"],
    decls: sharedDoubtDecls,
    outside: [{ axioms: ["sorryAx"], home: "Init.Prelude", kind: "axiom", name: "sorryAx" }],
    target: "M.top",
  }),
   sharedGraph = contract(sharedFacts),
   sharedTrust = analyzeTrust(sharedGraph),
   sharedBudget = budgetLemmas({ graph: sharedGraph, limit: 3, trust: sharedTrust });
  assert.ok(sharedBudget.kept.has("M.s1"));
  assert.ok(sharedBudget.kept.has("M.s2"));
  assert.ok(sharedBudget.kept.has("M.z1"));
});

test("checkAxioms fails loudly on missing or extra axioms", () => {
  const facts = makeFacts({
    axioms: ["propext", "Classical.choice"],
    decls: [makeDecl("M.top", { uses: ["propext"] })],
    outside: [{ axioms: ["propext"], home: "Init.Core", kind: "axiom", name: "propext" }],
    target: "M.top",
  }),
   graph = contract(facts);
  assert.throws(() => checkAxioms({ facts, graph }), /missing \[Classical\.choice\]/);
});

test("compileLean produces clean output with exit 0 and doubt output with exit 1", () => {
  const clean = makeFacts({
    axioms: ["propext"],
    decls: [
      makeDecl("Demo.main", {
        doc: "Main result. Extra details.",
        uses: ["Demo.helper", "propext"],
      }),
      makeDecl("Demo.helper"),
    ],
    outside: [{ axioms: ["propext"], home: "Init.Core", kind: "axiom", name: "propext" }],
    target: "Demo.main",
  }),
   outClean = compileLean(clean);
  assert.equal(outClean.exit, 0);
  assert.deepEqual([...outClean.files.keys()].sort(), ["facts.json", "lemmas.mmd", "report.md"]);
  assert.match(outClean.report, /Clean\. Closed proof/);

  const dirty = makeFacts({
    axioms: ["sorryAx"],
    decls: [
      makeDecl("Demo.main", { uses: ["Demo.helper"] }),
      makeDecl("Demo.helper", {
        sorries: [{ at: { column: 2, line: 5 }, synthetic: false }],
        uses: ["sorryAx"],
      }),
    ],
    outside: [{ axioms: ["sorryAx"], home: "Init.Prelude", kind: "axiom", name: "sorryAx" }],
    target: "Demo.main",
  }),
   outDirty = compileLean(dirty);
  assert.equal(outDirty.exit, 1);
  assert.match(outDirty.report, /## Doubt paths/);
  assert.match(outDirty.files.get("lemmas.mmd") ?? "", /n0 ==> n1/);
  assert.match(outDirty.files.get("lemmas.mmd") ?? "", /class n1 sorry/);
});

test("parseFacts rejects wrong format version and malformed fields", () => {
  assert.throws(() => parseFacts("{"), /Cannot parse facts JSON/);
  assert.throws(() => parseFacts(JSON.stringify({ format: 2 })), /at format: expected 1/);
  assert.throws(
    () => parseFacts(JSON.stringify({ format: 1, lean: 123 })),
    /at lean: expected a string/,
  );
});

test("toolchain parser accepts v4.34.1 and rejects unsupported pins", () => {
  assert.equal(parseLeanToolchain("leanprover/lean4:v4.34.1\n"), "v4.34.1");
  assert.equal(parseLeanToolchain("4.34.1\n"), "v4.34.1");
  assert.equal(assertSupportedLean("v4.34.1"), "v4.34.1");
  assert.throws(() => assertSupportedLean("v4.32.2"), /Unsupported Lean toolchain/);
  const tool = miseLeanTool({ platform: "linux_x86_64", version: "v4.34.1" });
  assert.ok(
    tool && tool.includes("3013aba02bb8bf31b1cf8c9d956d60fb95bb1c10920dfe91abcaa59cb461ddac"),
  );
});
