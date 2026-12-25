import { spanStrictlyInside } from '../ir.ts';
import type { Block, Goal, GoalId, RootBlock, Script, Step, StepId } from '../ir.ts';

export function inlineBlocks(input: { roots: RootBlock[]; script: Script }): RootBlock[] {
  const { roots, script } = input,
   goalById = new Map<GoalId, Goal>();
  for (const g of script.goals) {goalById.set(g.id, g);}
  const stepById = new Map<StepId, Step>();
  for (const s of script.steps) {stepById.set(s.id, s);}

  const isSpawnedOneStep = (parentStep: Step, child: Block): string | undefined => {
    if (child.into.length > 0) {return undefined;}
    if (child.steps.length !== 1) {return undefined;}
    if (child.marks.size > 0 || child.errorLabel !== undefined) {return undefined;}
    const goal = goalById.get(child.last);
    if (goal && goal.closedBy !== "proof") {return undefined;}
    const childStep = stepById.get(child.steps[0]);
    if (!childStep) {return undefined;}
    if (!spanStrictlyInside(parentStep.span, childStep.span)) {return undefined;}
    return childStep.text;
  },

   isInsideParent = (parentStep: Step, child: Block): boolean => {
    if (child.steps.length === 0) {return false;}
    const first = stepById.get(child.steps[0]);
    return first !== undefined && spanStrictlyInside(parentStep.span, first.span);
  },

   transform = (raw: Block): Block => {
    const block: Block = {
      ...raw,
      inlined: new Map(raw.inlined),
      into: raw.into.map(transform),
      marks: new Set(raw.marks),
      restsOnKinds: new Set(raw.restsOnKinds),
      steps: [...raw.steps],
    };

    while (block.steps.length > 0 && block.into.length > 1) {
      const lastStepId = block.steps.at(-1),
       parentStep = stepById.get(lastStepId);
      if (!parentStep) {break;}

      const hasExternalContinuation = block.into.some(
        (child) => !isInsideParent(parentStep, child),
      );
      if (!hasExternalContinuation) {break;}

      const remaining: Block[] = [],
       foldedTexts: string[] = [...(block.inlined.get(lastStepId) ?? [])];
      let didInline = false;

      for (const child of block.into) {
        const text = isSpawnedOneStep(parentStep, child);
        if (text === undefined) {
          remaining.push(child);
        } else {
          foldedTexts.push(text);
          didInline = true;
        }
      }

      if (!didInline) {break;}
      block.inlined.set(lastStepId, foldedTexts);

      if (remaining.length === 1) {
        const cont = remaining[0];
        for (const s of cont.steps) {block.steps.push(s);}
        for (const [k, v] of cont.inlined) {
          const prev = block.inlined.get(k);
          block.inlined.set(k, prev ? [...prev, ...v] : [...v]);
        }
        for (const m of cont.marks) {block.marks.add(m);}
        if (cont.restsOnKinds) {
          block.restsOnKinds ??= new Set();
          for (const k of cont.restsOnKinds) {block.restsOnKinds.add(k);}
        }
        block.errorLabel = cont.errorLabel ?? block.errorLabel;
        block.last = cont.last;
        block.into = cont.into;
      } else {
        block.into = remaining;
        break;
      }
    }

    return block;
  };

  return roots.map(({ root, block }) => ({ block: transform(block), root }));
}
