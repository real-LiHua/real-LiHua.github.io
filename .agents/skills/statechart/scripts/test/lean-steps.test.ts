import assert from "node:assert/strict";
import { test } from "node:test";
import { buildProofChart } from "../lean/backends/proof-chart.ts";
import { renderFlow } from "../lean/backends/mermaid.ts";
import { FORMAT_VERSION, SUPPORTED_LEAN } from '../lean/ir.ts';
import type { Decl, Event, Facts, Goal, Script, Step } from '../lean/ir.ts';
import { attribute } from "../lean/passes/attribute.ts";
import { buildBlocks } from "../lean/passes/blocks.ts";
import { budgetBlocks } from "../lean/passes/budget.ts";
import { checkTree } from "../lean/passes/check.ts";
import { contract } from "../lean/passes/contract.ts";
import { foldSiblings } from "../lean/passes/fold.ts";
import { inlineBlocks } from "../lean/passes/inline.ts";
import { markBlocks } from "../lean/passes/mark.ts";
import { analyzeTrust } from "../lean/passes/trust.ts";
import { compileLean } from "../lean/pipeline.ts";

const goal = (id: number, overrides: Partial<Goal> = {}): Goal => ({
  closedBy: "proof",
  final: "assigned",
  hyps: [],
  id,
  tag: undefined,
  target: `P ${id}`,
  ...overrides,
}),

 step = (id: number, text: string, overrides: Partial<Step> = {}): Step => ({
  id,
  kind: "Lean.Parser.Tactic.tactic",
  names: [],
  span: { column: 2, endColumn: 2 + text.length, endLine: id + 1, line: id + 1 },
  text,
  ...overrides,
}),

 ev = (stepId: number, fields: Partial<Omit<Event, "step">> = {}): Event => ({
  after: [],
  assigned: [],
  before: [],
  children: [],
  declared: [],
  reach: [],
  step: stepId,
  ...fields,
}),

 baseFacts = (script: Script, overrides: Partial<Facts> = {}): Facts => ({
  axioms: [],
  decls: [
    {
      doc: undefined,
      group: ["T.thm"],
      isUserDef: false,
      kind: "theorem",
      line: 1,
      module: "T",
      name: "T.thm",
      sorries: [],
      statement: "True",
      userName: "T.thm",
      uses: [],
      visible: true,
    },
  ],
  file: "T.lean",
  format: FORMAT_VERSION,
  lean: SUPPORTED_LEAN,
  messages: [],
  module: "T",
  outside: [],
  package: "pkg",
  script,
  target: "T.thm",
  targetSpan: { column: 0, endColumn: 1, endLine: 20, line: 1 },
  ...overrides,
});

test("blocks collapses linear chains and splits on branches", () => {
  const script: Script = {
    bodyText: "by intro a; intro b; constructor; exact h1; exact h2",
    events: [
      ev(0, { after: [1], assigned: [0], before: [0], declared: [1], reach: [[0, [1]]] }),
      ev(1, { after: [2], assigned: [1], before: [1], declared: [2], reach: [[1, [2]]] }),
      ev(2, { after: [3, 4], assigned: [2], before: [2], declared: [3, 4], reach: [[2, [3, 4]]] }),
      ev(3, { after: [], assigned: [3], before: [3], reach: [[3, []]] }),
      ev(4, { after: [], assigned: [4], before: [4], reach: [[4, []]] }),
    ],
    goals: [goal(0), goal(1), goal(2), goal(3, { tag: "left" }), goal(4, { tag: "right" })],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [
      step(0, "intro a"),
      step(1, "intro b"),
      step(2, "constructor"),
      step(3, "exact h1"),
      step(4, "exact h2"),
    ],
  },

   tree = attribute(script);
  checkTree({ script, tree });
  const roots = buildBlocks(tree);
  assert.equal(roots.length, 1);
  assert.deepEqual(roots[0].block.steps, [0, 1, 2]);
  assert.equal(roots[0].block.into.length, 2);
  assert.deepEqual(roots[0].block.into[0].steps, [3]);
  assert.deepEqual(roots[0].block.into[1].steps, [4]);
});

test("inline folds clean 1-step spawned sub-proofs and refuses marked sub-proofs", () => {
  const cleanScript: Script = {
    bodyText: "by have h := by decide; exact h",
    events: [
      ev(0, {
        after: [2],
        assigned: [0, 1],
        before: [0],
        children: [ev(1, { after: [], assigned: [1], before: [1], reach: [[1, []]] })],
        declared: [1, 2],
        reach: [
          [0, [1, 2]],
          [1, []],
        ],
      }),
      ev(2, { after: [], assigned: [2], before: [2], reach: [[2, []]] }),
    ],
    goals: [goal(0), goal(1), goal(2)],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [
      step(0, "have h := by decide", { span: { column: 2, endColumn: 21, endLine: 2, line: 2 } }),
      step(1, "decide", { span: { column: 15, endColumn: 21, endLine: 2, line: 2 } }),
      step(2, "exact h", { span: { column: 2, endColumn: 9, endLine: 3, line: 3 } }),
    ],
  },

   factsClean = baseFacts(cleanScript),
   graph = contract(factsClean),
   trust = analyzeTrust(graph),
   tree = attribute(cleanScript),
   marked = markBlocks({
    facts: factsClean,
    roots: buildBlocks(tree),
    script: cleanScript,
    tree,
    trust,
  }),
   inlined = inlineBlocks({ roots: marked, script: cleanScript });

  assert.equal(inlined[0].block.into.length, 0);
  assert.deepEqual(inlined[0].block.steps, [0, 2]);
  assert.deepEqual(inlined[0].block.inlined.get(0), ["decide"]);

  const sorryScript: Script = {
    ...cleanScript,
    goals: [goal(0), goal(1, { closedBy: "sorry" }), goal(2)],
    steps: [
      step(0, "have h := by sorry", { span: { column: 2, endColumn: 20, endLine: 2, line: 2 } }),
      step(1, "sorry", { span: { column: 15, endColumn: 20, endLine: 2, line: 2 } }),
      step(2, "exact h", { span: { column: 2, endColumn: 9, endLine: 3, line: 3 } }),
    ],
  },
   factsSorry = baseFacts(sorryScript, {
    axioms: ["sorryAx"],
    decls: [
      {
        ...factsClean.decls[0],
        sorries: [{ at: { column: 15, line: 2 }, synthetic: false }],
        uses: ["sorryAx"],
      },
    ],
    outside: [{ axioms: ["sorryAx"], home: "Init.Prelude", kind: "axiom", name: "sorryAx" }],
  }),
   treeS = attribute(sorryScript),
   markedS = markBlocks({
    facts: factsSorry,
    roots: buildBlocks(treeS),
    script: sorryScript,
    tree: treeS,
    trust: analyzeTrust(contract(factsSorry)),
  }),
   inlinedS = inlineBlocks({ roots: markedS, script: sorryScript });
  assert.equal(inlinedS[0].block.into.length, 2);
  assert.ok(inlinedS[0].block.into[0].marks.has("sorry"));
});

test("mark recovers dropped failing no-change step as errorLabel and marks restsOn from trust", () => {
  const script: Script = {
    bodyText: "by apply helper; omega",
    events: [
      ev(0, { after: [1], assigned: [0], before: [0], declared: [1], reach: [[0, [1]]] }),
      ev(1, { after: [1], assigned: [], before: [1] }),
    ],
    goals: [goal(0), goal(1, { closedBy: "error", final: "assigned" })],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [
      step(0, "apply helper", {
        names: ["T.helper"],
        span: { column: 2, endColumn: 14, endLine: 2, line: 2 },
      }),
      step(1, "omega", {
        span: { column: 2, endColumn: 7, endLine: 3, line: 3 },
      }),
    ],
  },
   facts = baseFacts(script, {
    axioms: ["sorryAx"],
    decls: [
      {
        doc: undefined,
        group: ["T.thm"],
        isUserDef: false,
        kind: "theorem",
        line: 1,
        module: "T",
        name: "T.thm",
        sorries: [{ at: { column: 2, line: 3 }, synthetic: true }],
        statement: "False",
        userName: "T.thm",
        uses: ["T.helper", "sorryAx"],
        visible: true,
      },
      {
        doc: undefined,
        group: ["T.helper"],
        isUserDef: false,
        kind: "theorem",
        line: 10,
        module: "T",
        name: "T.helper",
        sorries: [{ at: { column: 2, line: 11 }, synthetic: false }],
        statement: "False",
        userName: "T.helper",
        uses: ["sorryAx"],
        visible: true,
      },
    ],
    messages: [
      { at: { column: 2, line: 3 }, severity: "error", text: "omega could not prove the goal" },
    ],
    outside: [{ axioms: ["sorryAx"], home: "Init.Prelude", kind: "axiom", name: "sorryAx" }],
  }),

   out = compileLean(facts);
  assert.equal(out.exit, 1);
  const mmd = out.files.get("proof.mmd") ?? "";
  assert.match(mmd, /Failing step: omega/);
  assert.match(mmd, /class b0 error/);

  const outTactics = compileLean(facts, { tactics: true });
  assert.match(outTactics.files.get("proof.mmd") ?? "", /error: omega/);
});

test("fold keeps 2 distinct-goal branches separate, folds 3+ distinct-goal branches without false claims, and folds 2 identical-goal branches", () => {
  const twoDistinct: Script = {
    bodyText: "by cases x <;> simp",
    events: [
      ev(0, {
        after: [1, 2, 3],
        assigned: [0],
        before: [0],
        declared: [1, 2, 3],
        reach: [[0, [1, 2, 3]]],
      }),
      ev(1, { after: [], assigned: [1], before: [1], reach: [[1, []]] }),
      ev(2, { after: [], assigned: [2], before: [2], reach: [[2, []]] }),
      ev(3, { after: [], assigned: [3], before: [3], reach: [[3, []]] }),
    ],
    goals: [
      goal(0),
      goal(1, { tag: "a", target: "P 1" }),
      goal(2, { tag: "b", target: "P 2" }),
      goal(3, { closedBy: "sorry", tag: "c", target: "P 3" }),
    ],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [
      step(0, "cases x"),
      step(1, "simp", { span: { column: 2, endColumn: 6, endLine: 3, line: 3 } }),
      step(2, "simp", { span: { column: 2, endColumn: 6, endLine: 4, line: 4 } }),
      step(3, "sorry", { span: { column: 2, endColumn: 7, endLine: 5, line: 5 } }),
    ],
  },

   facts2 = baseFacts(twoDistinct, {
    axioms: ["sorryAx"],
    decls: [
      {
        ...baseFacts(twoDistinct).decls[0],
        sorries: [{ at: { column: 2, line: 5 }, synthetic: false }],
        uses: ["sorryAx"],
      },
    ],
    outside: [{ axioms: ["sorryAx"], home: "Init.Prelude", kind: "axiom", name: "sorryAx" }],
  }),
   tree2 = attribute(twoDistinct),
   folded2 = foldSiblings({
    roots: markBlocks({
      facts: facts2,
      roots: buildBlocks(tree2),
      script: twoDistinct,
      tree: tree2,
      trust: analyzeTrust(contract(facts2)),
    }),
    script: twoDistinct,
  });
  assert.equal(folded2[0].block.into.length, 3);
  assert.equal(folded2[0].block.into[0].times, 1);
  assert.equal(folded2[0].block.into[1].times, 1);
  assert.ok(folded2[0].block.into[2].marks.has("sorry"));

  const threeDistinct: Script = {
    bodyText: "by cases c <;> simp",
    events: [
      ev(0, {
        after: [1, 2, 3],
        assigned: [0],
        before: [0],
        declared: [1, 2, 3],
        reach: [[0, [1, 2, 3]]],
      }),
      ev(1, { after: [], assigned: [1], before: [1], reach: [[1, []]] }),
      ev(2, { after: [], assigned: [2], before: [2], reach: [[2, []]] }),
      ev(3, { after: [], assigned: [3], before: [3], reach: [[3, []]] }),
    ],
    goals: [
      goal(0, { target: "score c = 1" }),
      goal(1, { tag: "red", target: "score red = 1" }),
      goal(2, { tag: "green", target: "score green = 1" }),
      goal(3, { tag: "blue", target: "score blue = 1" }),
    ],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [step(0, "cases c"), step(1, "simp"), step(2, "simp"), step(3, "simp")],
  },
   out3 = compileLean(baseFacts(threeDistinct)),
   mmd3 = out3.files.get("proof.mmd") ?? "";
  assert.match(mmd3, /×3 \(red, green, blue\)/);
  assert.doesNotMatch(mmd3, /score red = 1/);
  assert.match(out3.report, /score red = 1/);
  assert.match(out3.report, /score green = 1/);
  assert.match(out3.report, /score blue = 1/);

  const twoIdentical: Script = {
    bodyText: "by constructor <;> rfl",
    events: [
      ev(0, {
        after: [1, 2],
        assigned: [0],
        before: [0],
        declared: [1, 2],
        reach: [[0, [1, 2]]],
      }),
      ev(1, { after: [], assigned: [1], before: [1], reach: [[1, []]] }),
      ev(2, { after: [], assigned: [2], before: [2], reach: [[2, []]] }),
    ],
    goals: [
      goal(0, { target: "True ∧ True" }),
      goal(1, { tag: "left", target: "True" }),
      goal(2, { tag: "right", target: "True" }),
    ],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [step(0, "constructor"), step(1, "rfl"), step(2, "rfl")],
  },
   outSame = compileLean(baseFacts(twoIdentical)),
   mmdSame = outSame.files.get("proof.mmd") ?? "";
  assert.match(mmdSame, /×2 \(left, right\)/);
  assert.match(mmdSame, /True/);
  assert.match(outSame.report, /root\.0\[1\]/);
  assert.match(outSame.report, /root\.0\[2\]/);
});

test("budgetBlocks summarizes largest clean subtrees and preserves all marked blocks", () => {
  const goals: Goal[] = [goal(0)],
   steps: Step[] = [step(0, "split_root")],
   rootChildren: number[] = [],
   events: Event[] = [];
  let gid = 1,
   sid = 1;

  for (let b = 0; b < 3; b++) {
    const branchId = gid++;
    goals.push(goal(branchId, { tag: `branch_${b}` }));
    rootChildren.push(branchId);
    const bStep = sid++;
    steps.push(step(bStep, `split_${b}`));
    const leaf1 = gid++,
     leaf2 = gid++;
    goals.push(goal(leaf1, { closedBy: b === 2 ? "sorry" : "proof" }), goal(leaf2));
    const l1Step = sid++,
     l2Step = sid++;
    steps.push(step(l1Step, b === 2 ? "sorry" : `leaf_${b}_1`), step(l2Step, `leaf_${b}_2`));
    events.push(
      ev(bStep, {
        after: [leaf1, leaf2],
        assigned: [branchId],
        before: [branchId],
        declared: [leaf1, leaf2],
        reach: [[branchId, [leaf1, leaf2]]],
      }),
     ev(l1Step, { after: [], assigned: [leaf1], before: [leaf1], reach: [[leaf1, []]] }), ev(l2Step, { after: [], assigned: [leaf2], before: [leaf2], reach: [[leaf2, []]] }));
  }
  events.unshift(
    ev(0, {
      after: rootChildren,
      assigned: [0],
      before: [0],
      declared: rootChildren,
      reach: [[0, rootChildren]],
    }),
  );

  const script: Script = {
    bodyText: "by ...",
    events,
    goals,
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps,
  },
   facts = baseFacts(script, {
    axioms: ["sorryAx"],
    decls: [
      {
        ...baseFacts(script).decls[0],
        sorries: [{ at: undefined, synthetic: false }],
        uses: ["sorryAx"],
      },
    ],
    outside: [{ axioms: ["sorryAx"], home: "Init.Prelude", kind: "axiom", name: "sorryAx" }],
  }),

   graph = contract(facts),
   tree = attribute(script),
   marked = markBlocks({
    facts,
    roots: buildBlocks(tree),
    script,
    tree,
    trust: analyzeTrust(graph),
  }),
   folded = foldSiblings({ roots: marked, script }),
   budgeted = budgetBlocks({ limit: 6, roots: folded });

  assert.equal(budgeted.totalBlocks, 10);
  assert.ok(budgeted.shownBlocks <= 6);
  assert.ok(budgeted.hiddenBlocks > 0);
  const mmd = renderFlow(buildProofChart({ budgeted, facts, graph, script }));
  assert.match(mmd, /all proven/);
  assert.match(mmd, /sorry/);
});

test("errors outside targetSpan do not fail a clean theorem", () => {
  const script: Script = {
    bodyText: "by rfl",
    events: [ev(0, { after: [], assigned: [0], before: [0], reach: [[0, []]] })],
    goals: [goal(0)],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [step(0, "rfl", { span: { column: 2, endColumn: 5, endLine: 2, line: 2 } })],
  },
   facts = baseFacts(script, {
    messages: [
      { at: { column: 2, line: 50 }, severity: "error", text: "unrelated theorem failed" },
    ],
    targetSpan: { column: 0, endColumn: 0, endLine: 3, line: 1 },
  }),
   out = compileLean(facts);
  assert.equal(out.exit, 0);
  assert.match(out.report, /Clean\. Closed proof/);
  assert.doesNotMatch(out.report, /unrelated theorem failed/);
});

test("tactics mode preserves unproven badges and lemma chart styles all trust.below lemmas", () => {
  const script: Script = {
    bodyText: "by exact midB",
    events: [ev(0, { after: [], assigned: [0], before: [0], reach: [[0, []]] })],
    goals: [goal(0)],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [step(0, "exact midB", { names: ["T.midB"] })],
  },
   facts = baseFacts(script, {
    axioms: ["sorryAx"],
    decls: [
      {
        doc: undefined,
        group: ["T.thm"],
        isUserDef: false,
        kind: "theorem",
        line: 1,
        module: "T",
        name: "T.thm",
        sorries: [],
        statement: "True",
        userName: "T.thm",
        uses: ["T.midA", "T.midB"],
        visible: true,
      },
      {
        doc: undefined,
        group: ["T.midA"],
        isUserDef: false,
        kind: "theorem",
        line: 2,
        module: "T",
        name: "T.midA",
        sorries: [],
        statement: "True",
        userName: "T.midA",
        uses: ["T.gap"],
        visible: true,
      },
      {
        doc: undefined,
        group: ["T.midB"],
        isUserDef: false,
        kind: "theorem",
        line: 3,
        module: "T",
        name: "T.midB",
        sorries: [],
        statement: "True",
        userName: "T.midB",
        uses: ["T.gap"],
        visible: true,
      },
      {
        doc: undefined,
        group: ["T.gap"],
        isUserDef: false,
        kind: "theorem",
        line: 4,
        module: "T",
        name: "T.gap",
        sorries: [{ at: { column: 2, line: 4 }, synthetic: false }],
        statement: "True",
        userName: "T.gap",
        uses: ["sorryAx"],
        visible: true,
      },
    ],
    outside: [{ axioms: ["sorryAx"], home: "Init.Prelude", kind: "axiom", name: "sorryAx" }],
  }),

   outTactics = compileLean(facts, { tactics: true });
  assert.equal(outTactics.exit, 1);
  assert.match(outTactics.files.get("proof.mmd") ?? "", /exact midB/);
  assert.match(outTactics.files.get("proof.mmd") ?? "", /Depends on unproven gap/);

  const lemmasMmd = outTactics.files.get("lemmas.mmd") ?? "",
   doubtClasses = [...lemmasMmd.matchAll(/^ {2}class n\d+ doubtPath$/gm)];
  assert.equal(doubtClasses.length, 2, lemmasMmd);
});

test("fold preserves nested child goals in report.md and intersects lemmas on different-goal folds", () => {
  const script: Script = {
    bodyText: "by split3",
    events: [
      ev(0, {
        after: [1, 2, 3],
        assigned: [0],
        before: [0],
        declared: [1, 2, 3],
        reach: [[0, [1, 2, 3]]],
      }),
      ev(1, {
        after: [4, 5, 2, 3],
        assigned: [1],
        before: [1, 2, 3],
        declared: [4, 5],
        reach: [[1, [4, 5]]],
      }),
      ev(4, { after: [5, 2, 3], assigned: [4], before: [4, 5, 2, 3], reach: [[4, []]] }),
      ev(5, { after: [2, 3], assigned: [5], before: [5, 2, 3], reach: [[5, []]] }),
      ev(2, {
        after: [6, 7, 3],
        assigned: [2],
        before: [2, 3],
        declared: [6, 7],
        reach: [[2, [6, 7]]],
      }),
      ev(6, { after: [7, 3], assigned: [6], before: [6, 7, 3], reach: [[6, []]] }),
      ev(7, { after: [3], assigned: [7], before: [7, 3], reach: [[7, []]] }),
      ev(3, {
        after: [8, 9],
        assigned: [3],
        before: [3],
        declared: [8, 9],
        reach: [[3, [8, 9]]],
      }),
      ev(8, { after: [9], assigned: [8], before: [8, 9], reach: [[8, []]] }),
      ev(9, { after: [], assigned: [9], before: [9], reach: [[9, []]] }),
    ],
    goals: [
      goal(0, { target: "TopGoal" }),
      goal(1, { tag: "c1", target: "Mid1" }),
      goal(2, { tag: "c2", target: "Mid2" }),
      goal(3, { tag: "c3", target: "Mid3" }),
      goal(4, { tag: "l1", target: "Leaf1" }),
      goal(5, { tag: "r1", target: "Right1" }),
      goal(6, { tag: "l2", target: "Leaf2" }),
      goal(7, { tag: "r2", target: "Right2" }),
      goal(8, { tag: "l3", target: "Leaf3" }),
      goal(9, { tag: "r3", target: "Right3" }),
    ],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [
      step(0, "split3"),
      step(1, "split2", { names: ["T.common", "T.onlyA"] }),
      step(2, "split2", { names: ["T.common", "T.onlyB"] }),
      step(3, "split2", { names: ["T.common", "T.onlyC"] }),
      step(4, "rfl"),
      step(5, "trivial"),
      step(6, "rfl"),
      step(7, "trivial"),
      step(8, "rfl"),
      step(9, "trivial"),
    ],
  },
   facts = baseFacts(script, {
    decls: [
      {
        doc: undefined,
        group: ["T.nested"],
        isUserDef: false,
        kind: "theorem",
        line: 1,
        module: "T",
        name: "T.nested",
        sorries: [],
        statement: "True",
        userName: "T.nested",
        uses: ["T.common", "T.onlyA", "T.onlyB", "T.onlyC"],
        visible: true,
      },
      ...["T.common", "T.onlyA", "T.onlyB", "T.onlyC"].map((name, i): Decl => ({
        doc: undefined,
        group: [name],
        isUserDef: false,
        kind: "theorem",
        line: i + 2,
        module: "T",
        name,
        sorries: [],
        statement: "True",
        userName: name,
        uses: [],
        visible: true,
      })),
    ],
    target: "T.nested",
  }),

   out = compileLean(facts);
  assert.equal(out.exit, 0);
  const proofMmd = out.files.get("proof.mmd") ?? "";
  assert.match(proofMmd, /×3 \(c1, c2, c3\)/);
  assert.match(proofMmd, /uses common/);
  assert.doesNotMatch(proofMmd, /onlyA|onlyB|onlyC/);
  assert.doesNotMatch(proofMmd, /Mid1|Leaf1|Right1/);
  for (const target of [
    "TopGoal",
    "Mid1",
    "Mid2",
    "Mid3",
    "Leaf1",
    "Right1",
    "Leaf2",
    "Right2",
    "Leaf3",
    "Right3",
  ]) {
    assert.match(out.report, new RegExp(`⊢ ${target}`), `report.md missing ${target}`);
  }
});
