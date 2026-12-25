import { LEMMA_NODES, PROOF_BLOCKS, byText, hasSubtreeMark } from '../ir.ts';
import type { BudgetedBlocks, BudgetedLemmas, Drawn, LemmaGraph, RootDrawn, Trust } from '../ir.ts';

export function budgetLemmas(input: {
  graph: LemmaGraph;
  trust: Trust;
  limit?: number;
}): BudgetedLemmas {
  const { graph, trust, limit = LEMMA_NODES } = input,
   kept = new Set<string>([graph.target]);
  for (const entry of trust.paths) {
    for (const node of entry.path) {kept.add(node);}
  }

  const parent = new Map<string, string | undefined>([[graph.target, undefined]]),
   bfsOrder: string[] = [graph.target];
  for (let i = 0; i < bfsOrder.length; i++) {
    const cur = bfsOrder[i],
     lemma = graph.lemmas.get(cur);
    if (!lemma) {continue;}
    for (const next of lemma.to.map((e) => e.name).sort(byText)) {
      if (parent.has(next)) {continue;}
      parent.set(next, cur);
      bfsOrder.push(next);
    }
  }

  for (const [name, ownDoubts] of trust.own) {
    if (ownDoubts.length === 0 || !parent.has(name)) {continue;}
    let cur: string | undefined = name;
    while (cur !== undefined) {
      kept.add(cur);
      cur = parent.get(cur);
    }
  }

  let frontier = [graph.target];
  const visited = new Set<string>([graph.target]);
  while (frontier.length > 0 && kept.size < limit) {
    const nextLevel = new Set<string>();
    for (const node of frontier) {
      const lemma = graph.lemmas.get(node);
      if (!lemma) {continue;}
      for (const edge of lemma.to) {
        if (!visited.has(edge.name)) {nextLevel.add(edge.name);}
      }
    }
    const sorted = [...nextLevel].sort(byText);
    for (const node of sorted) {
      visited.add(node);
      if (kept.size < limit) {kept.add(node);}
    }
    frontier = sorted;
  }

  const hidden = new Map<string, number>();
  for (const node of kept) {
    const lemma = graph.lemmas.get(node);
    if (!lemma) {continue;}
    let cutChildren = 0;
    for (const edge of lemma.to) {
      if (!kept.has(edge.name)) {cutChildren++;}
    }
    if (cutChildren > 0) {hidden.set(node, cutChildren);}
  }

  const total = graph.lemmas.size;
  return {
    cut: Math.max(0, total - kept.size),
    graph,
    hidden,
    kept,
    total,
  };
}

function countBlocks(node: Drawn): number {
  let total = 1;
  for (const child of node.into) {total += countBlocks(child);}
  return total;
}

function summarizeSubtree(node: Drawn): { steps: number; cases: number } {
  if (node.hidden) {return { cases: node.hidden.cases, steps: node.hidden.steps };}
  if (node.into.length === 0) {
    return { cases: node.times, steps: node.steps.length * node.times };
  }
  let steps = node.steps.length * node.times,
   cases = 0;
  for (const child of node.into) {
    const sub = summarizeSubtree(child);
    steps += sub.steps * node.times;
    cases += sub.cases * node.times;
  }
  return { cases, steps };
}

function cloneDrawn(node: Drawn): Drawn {
  return {
    ...node,
    differentGoals: node.differentGoals,
    foldedEntries: node.foldedEntries.map((e) => ({
      ...e,
      inlined: new Map(e.inlined),
      steps: [...e.steps],
    })),
    hidden: node.hidden ? { ...node.hidden } : undefined,
    inlined: new Map(node.inlined),
    into: node.into.map(cloneDrawn),
    marks: new Set(node.marks),
    restsOnKinds: node.restsOnKinds ? new Set(node.restsOnKinds) : undefined,
    steps: [...node.steps],
    tags: [...node.tags],
  };
}

interface Candidate {
  parent: Drawn;
  index: number;
  size: number;
  depth: number;
}

function collectCandidates(node: Drawn, depth: number, out: Candidate[]): void {
  for (let i = 0; i < node.into.length; i++) {
    const child = node.into[i];
    if (child.hidden !== undefined) {continue;}
    if (!hasSubtreeMark(child) && child.errorLabel === undefined) {
      const size = countBlocks(child);
      if (size > 1) {
        out.push({ depth: depth + 1, index: i, parent: node, size });
      }
    }
    collectCandidates(child, depth + 1, out);
  }
}

export function budgetBlocks(input: { roots: RootDrawn[]; limit?: number }): BudgetedBlocks {
  const { limit = PROOF_BLOCKS } = input,
   roots = input.roots.map(({ root, block }) => ({ block: cloneDrawn(block), root })),
   totalBlocks = roots.reduce((sum, r) => sum + countBlocks(r.block), 0);

  let shownBlocks = totalBlocks;
  while (shownBlocks > limit) {
    const candidates: Candidate[] = [];
    for (const r of roots) {collectCandidates(r.block, 0, candidates);}
    if (candidates.length === 0) {break;}

    candidates.sort((a, b) => b.size - a.size || b.depth - a.depth || b.index - a.index);
    const pick = candidates[0],
     target = pick.parent.into[pick.index],
     summary = summarizeSubtree(target);
    pick.parent.into[pick.index] = {
      ...target,
      hidden: summary,
      inlined: new Map(),
      into: [],
      steps: [],
    };
    shownBlocks -= pick.size - 1;
  }

  return {
    hiddenBlocks: Math.max(0, totalBlocks - shownBlocks),
    roots,
    shownBlocks,
    totalBlocks,
  };
}
