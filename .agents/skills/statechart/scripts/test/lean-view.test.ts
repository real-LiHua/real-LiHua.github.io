import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";
import { checkLeanView } from "../lean/frontends/view.ts";
import { FORMAT_VERSION, SUPPORTED_LEAN, clipLine, humanCaseTag, stripCasePrefix, summarizeDoc } from '../lean/ir.ts';
import type { Decl, Facts } from '../lean/ir.ts';
import { compileLean } from "../lean/pipeline.ts";

const makeDecl = (name: string, overrides: Partial<Decl> = {}): Decl => ({
  doc: undefined,
  group: [name],
  isUserDef: false,
  kind: "theorem",
  line: 1,
  module: "Pkg.Mod",
  name,
  sorries: [],
  statement: "True",
  userName: name,
  uses: [],
  visible: true,
  ...overrides,
}),

 richFacts = (): Facts => ({
  axioms: ["propext"],
  decls: [
    makeDecl("Pkg.main", {
      doc: "Reuse stays sound after a base advance. Extra detail omitted.",
      uses: ["Pkg.plumbing", "Pkg.leaf"],
    }),
    makeDecl("Pkg.plumbing", {
      doc: "Low-level plumbing helper.",
      uses: ["Pkg.leaf", "propext"],
    }),
    makeDecl("Pkg.leaf", {
      doc: "Ancestry is antisymmetric: two commits that reach each other are one.",
      module: "Pkg.Ancestry",
    }),
  ],
  file: "Pkg/Mod.lean",
  format: FORMAT_VERSION,
  lean: SUPPORTED_LEAN,
  messages: [],
  module: "Pkg.Mod",
  outside: [{ axioms: ["propext"], home: "Init.Core", kind: "axiom", name: "propext" }],
  package: "pkg",
  script: {
    bodyText: "by intro a; constructor ...",
    events: [
      {
        after: [1, 4],
        assigned: [0],
        before: [0],
        children: [],
        declared: [1, 4],
        reach: [[0, [1, 4]]],
        step: 0,
      },
      {
        after: [2, 3],
        assigned: [1],
        before: [1],
        children: [],
        declared: [2, 3],
        reach: [[1, [2, 3]]],
        step: 1,
      },
      {
        after: [],
        assigned: [2],
        before: [2],
        children: [],
        declared: [],
        reach: [[2, []]],
        step: 2,
      },
      {
        after: [],
        assigned: [3],
        before: [3],
        children: [],
        declared: [],
        reach: [[3, []]],
        step: 3,
      },
      {
        after: [],
        assigned: [4],
        before: [4],
        children: [],
        declared: [],
        reach: [[4, []]],
        step: 4,
      },
    ],
    goals: [
      {
        closedBy: "proof",
        final: "assigned",
        hyps: [0, 1, 2],
        id: 0,
        tag: undefined,
        target: "∀ a, Common a ↔ Anc a",
      },
      {
        closedBy: "proof",
        final: "assigned",
        hyps: [0, 1, 2],
        id: 1,
        tag: "mp",
        target: "Common a → Anc a",
      },
      {
        closedBy: "proof",
        final: "assigned",
        hyps: [0, 1, 2, 3],
        id: 2,
        tag: "mp.inl",
        target: "Anc a",
      },
      {
        closedBy: "proof",
        final: "assigned",
        hyps: [0, 1, 2, 4],
        id: 3,
        tag: "mp.inr",
        target: "Anc a",
      },
      {
        closedBy: "proof",
        final: "assigned",
        hyps: [0, 1, 2],
        id: 4,
        tag: "mpr",
        target: "Anc a → Common a",
      },
    ],
    hyps: [
      { name: "C", type: "Type", value: undefined },
      { name: "par", type: "C → C → Prop", value: undefined },
      { name: "wf", type: "Acyclic par", value: undefined },
      { name: "aListed", type: "listed a", value: undefined },
      { name: "onT0", type: "Anc par t0 a", value: undefined },
    ],
    roots: [{ goal: 0, where: "body" }],
    steps: [
      {
        id: 0,
        kind: "Lean.Parser.Tactic.constructor",
        names: [],
        span: { column: 2, endColumn: 13, endLine: 2, line: 2 },
        text: "constructor",
      },
      {
        id: 1,
        kind: "Lean.Parser.Tactic.cases",
        names: [],
        span: { column: 2, endColumn: 9, endLine: 3, line: 3 },
        text: "cases h",
      },
      {
        id: 2,
        kind: "Lean.Parser.Tactic.exact",
        names: ["Pkg.leaf"],
        span: { column: 4, endColumn: 19, endLine: 4, line: 4 },
        text: "exact leaf_left",
      },
      {
        id: 3,
        kind: "Lean.Parser.Tactic.exact",
        names: [],
        span: { column: 4, endColumn: 20, endLine: 5, line: 5 },
        text: "exact leaf_right",
      },
      {
        id: 4,
        kind: "Lean.Parser.Tactic.exact",
        names: ["Pkg.plumbing"],
        span: { column: 2, endColumn: 18, endLine: 6, line: 6 },
        text: "exact reverse_ok",
      },
    ],
  },
  target: "Pkg.main",
  targetSpan: { column: 0, endColumn: 1, endLine: 20, line: 1 },
});

test("clipLine and summarizeDoc truncate on word or clause boundaries without mid-word cuts", () => {
  const longDoc = "Ancestry is antisymmetric: two commits that reach each other are one.";
  assert.equal(summarizeDoc(longDoc, 64), "Ancestry is antisymmetric");

  const longSentence = "Every listed commit descends from the old tip by walking parent links.",
   clipped = clipLine(longSentence, 40);
  assert.equal(clipped, "Every listed commit descends from the…");
  assert.equal(clipped.includes("old…"), false);
  assert.ok(clipped.length <= 40);

  const astral = "𝕏".repeat(20),
   clippedAstral = clipLine(astral, 10);
  assert.equal([...clippedAstral].length, 10);
  assert.equal(clippedAstral.includes("\uFFFD"), false);
});

test("standard case tags translate to plain English and strip repeated parent prefixes", () => {
  assert.equal(humanCaseTag("mp"), "Forward");
  assert.equal(humanCaseTag("mpr"), "Reverse");
  assert.equal(humanCaseTag("inl"), "Left case");
  assert.equal(humanCaseTag("inr"), "Right case");
  assert.equal(humanCaseTag("zero"), "Base case");
  assert.equal(humanCaseTag("succ"), "Inductive step");
  assert.equal(humanCaseTag("nil"), "Empty list");
  assert.equal(humanCaseTag("cons"), "Non-empty list");
  assert.equal(humanCaseTag("true"), "When true");
  assert.equal(humanCaseTag("false"), "When false");

  assert.equal(stripCasePrefix({ ancestorTags: ["mp"], rawTag: "mp.inl" }), "inl");
  assert.equal(
    humanCaseTag(stripCasePrefix({ ancestorTags: ["mp"], rawTag: "mp.inl" })),
    "Left case",
  );
  assert.equal(
    humanCaseTag(stripCasePrefix({ ancestorTags: ["mp"], rawTag: "mp.inr" })),
    "Right case",
  );
});

test("cleaner defaults omit root binder preamble and raw tactics, lead lemmas with docstrings, and keep full details in report.md", () => {
  const out = compileLean(richFacts());
  assert.equal(out.exit, 0);

  const lemmasMmd = out.files.get("lemmas.mmd") ?? "";
  assert.match(lemmasMmd, /Reuse stays sound after a base advance\.<br\/>main/);
  assert.match(lemmasMmd, /Ancestry is antisymmetric<br\/>leaf/);
  assert.match(lemmasMmd, /Arrows mean uses/);
  assert.match(lemmasMmd, /Theorem/);
  assert.doesNotMatch(lemmasMmd, /Target theorem/);

  const proofMmd = out.files.get("proof.mmd") ?? "";
  assert.doesNotMatch(proofMmd, /C : Type/);
  assert.doesNotMatch(proofMmd, /par : C/);
  assert.doesNotMatch(proofMmd, /exact leaf_left/);
  assert.doesNotMatch(proofMmd, /⊢/);
  assert.match(proofMmd, /\+ aListed : listed a/);
  assert.match(proofMmd, /uses leaf/);
  assert.match(proofMmd, /Proven/);
  assert.match(proofMmd, /\|"Forward"\|/);
  assert.match(proofMmd, /\|"Reverse"\|/);
  assert.match(proofMmd, /\|"Left case"\|/);
  assert.match(proofMmd, /\|"Right case"\|/);
  assert.doesNotMatch(proofMmd, /mp\.inl|mp\.inr/);

  assert.match(out.report, /`C : Type`/);
  assert.match(out.report, /Tactics: `exact leaf_left`/);

  const withTactics = compileLean(richFacts(), { tactics: true }),
   tacticsMmd = withTactics.files.get("proof.mmd") ?? "";
  assert.match(tacticsMmd, /exact leaf_left/);
  assert.match(tacticsMmd, /⊢ ∀ a, Common a ↔ Anc a/);
});

test("view hides clean plumbing lemmas while preserving transitive edges and axiom parity", () => {
  const view = checkLeanView(
    {
      branch: (info: { id: string; isRoot: boolean; isLeaf: boolean }) => {
        if (info.isRoot) {return { detail: "Two directions", label: "Show common ancestors match" };}
        if (info.id === "root.0.0") {return "Listed commit cannot be old tip";}
        return;
      },
      caseLabel: (tag: string) => (tag === "mp" ? "Old implies new" : undefined),
      group: (info: { shortName: string }) =>
        info.shortName === "leaf" ? "Graph fundamentals" : undefined,
      lemma: (info: { shortName: string }) => {
        if (info.shortName === "plumbing") {return null;}
        if (info.shortName === "main") {return { group: "Main claim", label: "Reuse stays sound" };}
        if (info.shortName === "leaf") {return { label: "No two distinct commits reach each other" };}
        return;
      },
      title: { lemmas: "Merge base reuse guarantees", proof: "Why reuse is sound" },
    },
    inspect,
  ),

   out = compileLean(richFacts(), { view });
  assert.equal(out.exit, 0);

  const lemmasMmd = out.files.get("lemmas.mmd") ?? "";
  assert.match(lemmasMmd, /title: "Merge base reuse guarantees"/);
  assert.match(lemmasMmd, /Main claim/);
  assert.match(lemmasMmd, /Graph fundamentals/);
  assert.match(lemmasMmd, /Reuse stays sound/);
  assert.match(lemmasMmd, /No two distinct commits reach each other/);
  assert.doesNotMatch(lemmasMmd, /plumbing/);
  assert.match(lemmasMmd, /n0 --> n1/);
  assert.match(lemmasMmd, /View hides 1 supporting lemma/);
  assert.match(out.report, /view hides 1 supporting lemma/);

  const proofMmd = out.files.get("proof.mmd") ?? "";
  assert.match(proofMmd, /title: "Why reuse is sound"/);
  assert.match(proofMmd, /Show common ancestors match<br\/>────────<br\/>Two directions/);
  assert.match(proofMmd, /Listed commit cannot be old tip/);
  assert.match(proofMmd, /\|"Old implies new"\|/);
});

test("view soundness rejects hiding target, sorry, custom axiom, native axiom, or error nodes", () => {
  const hideTarget = checkLeanView({ lemma: () => null }, inspect);
  assert.throws(() => compileLean(richFacts(), { view: hideTarget }), /target theorem/);

  const sorryFacts: Facts = {
    ...richFacts(),
    axioms: ["propext", "sorryAx"],
    decls: [
      makeDecl("Pkg.main", { uses: ["Pkg.gap", "propext"] }),
      makeDecl("Pkg.gap", {
        sorries: [{ at: { column: 2, line: 4 }, synthetic: false }],
        uses: ["sorryAx"],
      }),
    ],
    outside: [
      { axioms: ["propext"], home: "Init.Core", kind: "axiom", name: "propext" },
      { axioms: ["sorryAx"], home: "Init.Prelude", kind: "axiom", name: "sorryAx" },
    ],
    script: undefined,
  },
   hideGap = checkLeanView(
    {
      lemma: (info: { shortName: string }) =>
        info.shortName === "gap" ? { hide: true, label: "x" } : undefined,
    },
    inspect,
  );
  assert.throws(() => compileLean(sorryFacts, { view: hideGap }), /unproven gap \(sorry\)/);

  const axiomFacts: Facts = {
    ...sorryFacts,
    axioms: ["Pkg.oracle"],
    decls: [
      makeDecl("Pkg.main", { uses: ["Pkg.oracle"] }),
      makeDecl("Pkg.oracle", { kind: "axiom" }),
    ],
    outside: [],
  },
   hideAx = checkLeanView(
    { lemma: (info: { shortName: string }) => (info.shortName === "oracle" ? null : undefined) },
    inspect,
  );
  assert.throws(() => compileLean(axiomFacts, { view: hideAx }), /custom axiom/);

  const errFacts: Facts = {
    ...sorryFacts,
    decls: [
      makeDecl("Pkg.main", { uses: ["Pkg.broken", "propext"] }),
      makeDecl("Pkg.broken", {
        sorries: [{ at: { column: 2, line: 9 }, synthetic: true }],
        uses: ["sorryAx"],
      }),
    ],
  },
   hideErr = checkLeanView(
    { lemma: (info: { shortName: string }) => (info.shortName === "broken" ? null : undefined) },
    inspect,
  );
  assert.throws(() => compileLean(errFacts, { view: hideErr }), /failing step/);

  const restsOnFacts: Facts = {
    ...sorryFacts,
    decls: [
      makeDecl("Pkg.main", { uses: ["Pkg.mid", "propext"] }),
      makeDecl("Pkg.mid", { uses: ["Pkg.gap"] }),
      makeDecl("Pkg.gap", {
        sorries: [{ at: { column: 2, line: 4 }, synthetic: false }],
        uses: ["sorryAx"],
      }),
    ],
  },
   hideRestsOn = checkLeanView(
    { lemma: (info: { shortName: string }) => (info.shortName === "mid" ? null : undefined) },
    inspect,
  );
  assert.throws(
    () => compileLean(restsOnFacts, { view: hideRestsOn }),
    /depends on an unproven gap or axiom/,
  );

  const nativeFacts: Facts = {
    ...sorryFacts,
    axioms: ["Lean.ofReduceBool", "Pkg.main._native.native_decide.ax_1"],
    decls: [
      makeDecl("Pkg.main", { uses: ["Pkg.main._native.native_decide.ax_1"] }),
      makeDecl("Pkg.main._native.native_decide.ax_1", {
        kind: "axiom",
        uses: ["Lean.ofReduceBool"],
      }),
    ],
    outside: [
      {
        axioms: ["Lean.ofReduceBool"],
        home: "Init.Data.Bool",
        kind: "axiom",
        name: "Lean.ofReduceBool",
      },
    ],
  },
   hideNative = checkLeanView(
    {
      lemma: (info: { name: string }) =>
        info.name === "Pkg.main._native.native_decide.ax_1" ? null : undefined,
    },
    inspect,
  );
  assert.throws(() => compileLean(nativeFacts, { view: hideNative }), /unchecked native code/);
});

test("view mutations to info.newHyps cannot rewrite proof.mmd, report.md, or facts.json", () => {
  const mutating = checkLeanView(
    {
      branch: (info: { newHyps: { type: string }[] }) => {
        for (const h of info.newHyps) {h.type = "FALSE FACT";}
        return;
      },
    },
    inspect,
  ),
   out = compileLean(richFacts(), { view: mutating });
  assert.equal(out.exit, 0);
  assert.doesNotMatch(out.files.get("proof.mmd") ?? "", /FALSE FACT/);
  assert.doesNotMatch(out.report, /FALSE FACT/);
  assert.doesNotMatch(out.files.get("facts.json") ?? "", /FALSE FACT/);
});

test("view cannot mask sorry trust classes or turn an unproven branch green", () => {
  const facts: Facts = {
    ...richFacts(),
    axioms: ["sorryAx"],
    decls: [
      makeDecl("Pkg.main", {
        sorries: [{ at: { column: 2, line: 3 }, synthetic: false }],
        uses: ["sorryAx"],
      }),
    ],
    outside: [{ axioms: ["sorryAx"], home: "Init.Prelude", kind: "axiom", name: "sorryAx" }],
    script: {
      bodyText: "by sorry",
      events: [
        {
          after: [],
          assigned: [0],
          before: [0],
          children: [],
          declared: [],
          reach: [[0, []]],
          step: 0,
        },
      ],
      goals: [
        { closedBy: "sorry", final: "assigned", hyps: [], id: 0, tag: undefined, target: "False" },
      ],
      hyps: [],
      roots: [{ goal: 0, where: "body" }],
      steps: [
        {
          id: 0,
          kind: "Lean.Parser.Tactic.tacticSorry",
          names: ["sorryAx"],
          span: { column: 2, endColumn: 7, endLine: 3, line: 3 },
          text: "sorry",
        },
      ],
    },
  },
   whitewash = checkLeanView(
    {
      branch: () => ({ label: "Looks totally fine" }),
      lemma: () => "Totally verified claim",
    },
    inspect,
  ),
   out = compileLean(facts, { view: whitewash });
  assert.equal(out.exit, 1);
  assert.match(out.files.get("lemmas.mmd") ?? "", /Unproven gap \(sorry\)/);
  assert.match(out.files.get("lemmas.mmd") ?? "", /class n0 sorry/);
  assert.match(out.files.get("proof.mmd") ?? "", /Unproven gap \(sorry\)/);
  assert.match(out.files.get("proof.mmd") ?? "", /class b0 sorry/);
  assert.doesNotMatch(out.files.get("proof.mmd") ?? "", /class b0 closed/);
});

test("checkLeanView strictly validates exports and return types", () => {
  assert.throws(() => checkLeanView({ bogus: 1 }, inspect), /does not read/);
  assert.throws(() => checkLeanView({ title: 42 }, inspect), /title must be/);
  assert.throws(() => checkLeanView({ title: { extra: "x" } }, inspect), /unknown keys/);
  assert.throws(() => checkLeanView({ lemma: "not-a-fn" }, inspect), /lemma must be a function/);

  const badLemma = checkLeanView({ lemma: () => "" }, inspect);
  assert.throws(() => compileLean(richFacts(), { view: badLemma }), /lemma\(\) returned/);

  const badBranchKey = checkLeanView({ branch: () => ({ color: "green", label: "ok" }) }, inspect);
  assert.throws(() => compileLean(richFacts(), { view: badBranchKey }), /unknown keys/);

  const badCase = checkLeanView({ caseLabel: () => "NaN" }, inspect);
  assert.throws(() => compileLean(richFacts(), { view: badCase }), /caseLabel\(\) returned/);
});
