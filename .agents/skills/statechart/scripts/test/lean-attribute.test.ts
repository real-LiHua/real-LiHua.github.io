import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import type { Event, Goal, Script, Step } from "../lean/ir.ts";
import { attribute } from "../lean/passes/attribute.ts";
import { checkTree } from "../lean/passes/check.ts";

const goal = (id: number, overrides: Partial<Goal> = {}): Goal => ({
  closedBy: "proof",
  final: "assigned",
  hyps: [],
  id,
  tag: undefined,
  target: `G${id}`,
  ...overrides,
}),

 step = (id: number, text: string, line = id + 1): Step => ({
  id,
  kind: "Lean.Parser.Tactic.tactic",
  names: [],
  span: { column: 2, endColumn: 2 + text.length, endLine: line, line },
  text,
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
});

test("linear tactic sequence attributes each step to its own goal", () => {
  const script: Script = {
    bodyText: "by intro x; simp; rfl",
    events: [
      ev(0, { after: [1], assigned: [0], before: [0], declared: [1], reach: [[0, [1]]] }),
      ev(1, { after: [2], assigned: [1], before: [1], declared: [2], reach: [[1, [2]]] }),
      ev(2, { after: [], assigned: [2], before: [2], declared: [], reach: [[2, []]] }),
    ],
    goals: [goal(0), goal(1), goal(2)],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [step(0, "intro x"), step(1, "simp"), step(2, "rfl")],
  },

   tree = attribute(script);
  checkTree({ script, tree });
  assert.deepEqual(tree.closes.get(0), { opens: [1], step: 0 });
  assert.deepEqual(tree.closes.get(1), { opens: [2], step: 1 });
  assert.deepEqual(tree.closes.get(2), { opens: [], step: 2 });
});

test("cases with inline arms attributes parent split and child closes", () => {
  const script: Script = {
    bodyText: "by cases n with | zero => rfl | succ k => omega",
    events: [
      ev(0, {
        after: [],
        assigned: [0, 1, 2],
        before: [0],
        children: [
          ev(1, { after: [], assigned: [1], before: [1], reach: [[1, []]] }),
          ev(2, { after: [], assigned: [2], before: [2], reach: [[2, []]] }),
        ],
        declared: [1, 2],
        reach: [
          [0, [1, 2]],
          [1, []],
          [2, []],
        ],
      }),
    ],
    goals: [goal(0), goal(1, { tag: "zero" }), goal(2, { tag: "succ" })],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [step(0, "cases n with"), step(1, "rfl"), step(2, "omega")],
  },

   tree = attribute(script);
  checkTree({ script, tree });
  assert.deepEqual(tree.closes.get(0), { opens: [1, 2], step: 0 });
  assert.deepEqual(tree.closes.get(1), { opens: [], step: 1 });
  assert.deepEqual(tree.closes.get(2), { opens: [], step: 2 });
});

test("combinator <;> lets children own all closes without container stealing them", () => {
  const script: Script = {
    bodyText: "by constructor <;> rfl",
    events: [
      ev(0, {
        after: [],
        assigned: [0, 1, 2],
        before: [0],
        children: [
          ev(1, {
            after: [1, 2],
            assigned: [0],
            before: [0],
            declared: [1, 2],
            reach: [[0, [1, 2]]],
          }),
          ev(2, { after: [], assigned: [1], before: [1], reach: [[1, []]] }),
          ev(3, { after: [], assigned: [2], before: [2], reach: [[2, []]] }),
        ],
        declared: [1, 2],
        reach: [
          [0, [1, 2]],
          [1, []],
          [2, []],
        ],
      }),
    ],
    goals: [goal(0), goal(1), goal(2)],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [step(0, "constructor <;> rfl"), step(1, "constructor"), step(2, "rfl"), step(3, "rfl")],
  },

   tree = attribute(script);
  checkTree({ script, tree });
  assert.deepEqual(tree.closes.get(0), { opens: [1, 2], step: 1 });
  assert.deepEqual(tree.closes.get(1), { opens: [], step: 2 });
  assert.deepEqual(tree.closes.get(2), { opens: [], step: 3 });
});

test("backtracking first and try drop dead branches and gone goals cleanly", () => {
  const script: Script = {
    bodyText: "by first | (constructor; fail) | exact h",
    events: [
      ev(0, {
        after: [],
        assigned: [0],
        before: [0],
        children: [
          ev(1, {
            after: [1, 2],
            assigned: [0],
            before: [0],
            declared: [1, 2],
            reach: [[0, [1, 2]]],
          }),
          ev(2, { after: [], assigned: [0], before: [0], reach: [[0, []]] }),
        ],
        declared: [],
        reach: [[0, []]],
      }),
    ],
    goals: [
      goal(0),
      goal(1, { closedBy: undefined, final: "gone" }),
      goal(2, { closedBy: undefined, final: "gone" }),
    ],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [step(0, "first"), step(1, "constructor"), step(2, "exact h")],
  },

   tree = attribute(script);
  checkTree({ script, tree });
  assert.deepEqual(tree.closes.get(0), { opens: [], step: 2 });
});

test("try that rolls back a failing child leaves goal open instead of pointing to gone goals", () => {
  const script: Script = {
    bodyText: "by try (constructor; fail)",
    events: [
      ev(0, {
        after: [0],
        assigned: [],
        before: [0],
        children: [
          ev(1, {
            after: [1, 2],
            assigned: [0],
            before: [0],
            declared: [1, 2],
            reach: [[0, [1, 2]]],
          }),
        ],
        declared: [],
      }),
    ],
    goals: [
      goal(0, { closedBy: undefined, final: "open" }),
      goal(1, { closedBy: undefined, final: "gone" }),
      goal(2, { closedBy: undefined, final: "gone" }),
    ],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [step(0, "try"), step(1, "constructor")],
  },

   tree = attribute(script);
  checkTree({ script, tree });
  assert.equal(tree.closes.has(0), false);
});

test("spawned sub-proof inside have attaches both sub-proof and continuation goals", () => {
  const script: Script = {
    bodyText: "by have h := by simp; exact h",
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
    steps: [step(0, "have h := by simp"), step(1, "simp"), step(2, "exact h")],
  },

   tree = attribute(script);
  checkTree({ script, tree });
  assert.deepEqual(tree.closes.get(0), { opens: [1, 2], step: 0 });
  assert.deepEqual(tree.closes.get(1), { opens: [], step: 1 });
  assert.deepEqual(tree.closes.get(2), { opens: [], step: 2 });
});

test("multi-goal assignment splits subgoals cleanly by reach without creating multi-parent goals", () => {
  const script: Script = {
    bodyText: "by all_goals constructor",
    events: [
      ev(0, { after: [1, 2], assigned: [0], before: [0], declared: [1, 2], reach: [[0, [1, 2]]] }),
      ev(1, {
        after: [3, 4],
        assigned: [1, 2],
        before: [1, 2],
        declared: [3, 4],
        reach: [
          [1, [3]],
          [2, [4]],
        ],
      }),
      ev(2, { after: [], assigned: [3], before: [3], reach: [[3, []]] }),
      ev(3, { after: [], assigned: [4], before: [4], reach: [[4, []]] }),
    ],
    goals: [goal(0), goal(1), goal(2), goal(3), goal(4)],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [step(0, "constructor"), step(1, "all_goals refine"), step(2, "rfl"), step(3, "rfl")],
  },

   tree = attribute(script);
  checkTree({ script, tree });
  assert.deepEqual(tree.closes.get(1), { opens: [3], step: 1 });
  assert.deepEqual(tree.closes.get(2), { opens: [4], step: 1 });
});

test("checkTree rejects gone reachable goals and multi-parent goals", () => {
  const scriptGone: Script = {
    bodyText: "",
    events: [],
    goals: [goal(0), goal(1, { closedBy: undefined, final: "gone" })],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [step(0, "bad")],
  };
  assert.throws(
    () =>
      checkTree({
        script: scriptGone,
        tree: {
          closes: new Map([[0, { opens: [1], step: 0 }]]),
          notes: [],
          roots: scriptGone.roots,
        },
      }),
    /is gone/,
  );

  const scriptMulti: Script = {
    bodyText: "",
    events: [],
    goals: [goal(0), goal(1), goal(2), goal(3)],
    hyps: [],
    roots: [{ goal: 0, where: "body" }],
    steps: [step(0, "s0"), step(1, "s1"), step(2, "s2"), step(3, "s3")],
  };
  assert.throws(
    () =>
      checkTree({
        script: scriptMulti,
        tree: {
          closes: new Map([
            [0, { opens: [1, 2], step: 0 }],
            [1, { opens: [3], step: 1 }],
            [2, { opens: [3], step: 2 }],
            [3, { opens: [], step: 3 }],
          ]),
          notes: [],
          roots: scriptMulti.roots,
        },
      }),
    /multiple parents/,
  );
});

interface GenNode {
  id: number;
  children: GenNode[];
}

function genTree(branching: number[]): { root: GenNode; allIds: number[] } {
  let nextId = 1;
  const allIds = [0],
   root: GenNode = { children: [], id: 0 },
   leaves: GenNode[] = [root];
  for (const arity of branching) {
    if (leaves.length === 0) {break;}
    const leaf = leaves.shift()!;
    for (let i = 0; i < arity; i++) {
      const ch: GenNode = { children: [], id: nextId++ };
      allIds.push(ch.id);
      leaf.children.push(ch);
      leaves.push(ch);
    }
  }
  return { allIds, root };
}

test("fast-check: random proof trees with injected no-op wrappers and rolled-back dead branches preserve exact attribution", () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ max: 3, min: 0 }), { maxLength: 10, minLength: 1 }),
      fc.array(fc.boolean(), { maxLength: 20, minLength: 1 }),
      (branching, noiseFlags) => {
        const { root, allIds } = genTree(branching),
         goals: Goal[] = allIds.map((id) => goal(id)),
         steps: Step[] = [];
        let nextStepId = 0,
         nextGoneId = allIds.length;
        const expected = new Map<number, { step: number; opens: number[] }>(),

         addStep = (text: string) => {
          const id = nextStepId++;
          steps.push(step(id, text, id + 1));
          return id;
        },

         emitNode = (
          node: GenNode,
          idx: number,
        ): { event: Event; allAssigned: number[]; allDeclared: number[] } => {
          const sid = addStep(`step_${node.id}`),
           childIds = node.children.map((c) => c.id);
          expected.set(node.id, { opens: childIds, step: sid });

          const childEvents: Event[] = [],
           allAssigned: number[] = [node.id],
           allDeclared: number[] = [...childIds],
           reachEntries: [number, number[]][] = [[node.id, childIds]],

           injectDead = noiseFlags[idx % noiseFlags.length] && node.children.length > 0;
          if (injectDead) {
            const deadGoal = nextGoneId++;
            goals.push(goal(deadGoal, { closedBy: undefined, final: "gone" }));
            const deadStep = addStep("dead_try");
            childEvents.push(
              ev(deadStep, {
                after: [deadGoal],
                assigned: [node.id],
                before: [node.id],
                declared: [deadGoal],
                reach: [[node.id, [deadGoal]]],
              }),
            );
          }

          for (const [ci, ch] of node.children.entries()) {
            const sub = emitNode(ch, idx + ci + 1);
            childEvents.push(sub.event);
            for (const a of sub.allAssigned) {allAssigned.push(a);}
            for (const d of sub.allDeclared) {allDeclared.push(d);}
            reachEntries.push([ch.id, ch.children.map((gc) => gc.id)]);
          }

          const mainEvent = ev(sid, {
            after: [],
            assigned: allAssigned,
            before: [node.id],
            children: childEvents,
            declared: allDeclared,
            reach: reachEntries,
          }),

           wrapNoop = noiseFlags[(idx + 3) % noiseFlags.length];
          if (wrapNoop) {
            const noopStep = addStep("noop_container"),
             noChangeStep = addStep("swap");
            return {
              allAssigned,
              allDeclared,
              event: ev(noopStep, {
                after: [],
                assigned: allAssigned,
                before: [node.id],
                children: [ev(noChangeStep, { after: [node.id], before: [node.id] }), mainEvent],
                declared: allDeclared,
                reach: reachEntries,
              }),
            };
          }

          return { allAssigned, allDeclared, event: mainEvent };
        },

         built = emitNode(root, 0),
         script: Script = {
          bodyText: "by ...",
          events: [built.event],
          goals,
          hyps: [],
          roots: [{ goal: 0, where: "body" }],
          steps,
        },

         tree = attribute(script);
        checkTree({ script, tree });
        for (const [gid, exp] of expected) {
          assert.deepEqual(tree.closes.get(gid), exp);
        }
      },
    ),
    { numRuns: 100 },
  );
});
