import { doubtKey, hasSubtreeMark, isNativeAxiom, isStandardAxiom, spanContainsPlace, spanSize } from '../ir.ts';
import type { Block, Decl, Doubt, DoubtKind, Event, Facts, Goal, GoalId, Outside, ProofTree, RootBlock, Script, Step, StepId, Trust } from '../ir.ts';

function innermostStepAt(
  steps: readonly Step[],
  at: { line: number; column: number },
): StepId | undefined {
  let best: Step | undefined,
   bestSize = Number.MAX_SAFE_INTEGER;
  for (const s of steps) {
    if (!spanContainsPlace(s.span, at)) {continue;}
    const sz = spanSize(s.span);
    if (sz < bestSize) {
      best = s;
      bestSize = sz;
    }
  }
  return best?.id;
}

function collectEvents(events: readonly Event[], out: Event[]): void {
  for (const ev of events) {
    out.push(ev);
    collectEvents(ev.children, out);
  }
}

interface TaintEntry {
  kinds: Set<DoubtKind>;
  keys: Set<string>;
}

function addTaintEntry(
  map: Map<string, TaintEntry>,
  name: string,
  kinds: Iterable<DoubtKind>,
  keys: Iterable<string>,
): void {
  let entry = map.get(name);
  if (!entry) {
    entry = { keys: new Set<string>(), kinds: new Set<DoubtKind>() };
    map.set(name, entry);
  }
  for (const k of kinds) {entry.kinds.add(k);}
  for (const key of keys) {entry.keys.add(key);}
}

function buildAllTaint(
  facts: Facts,
  trust: Trust,
  targetDoubtKinds: ReadonlySet<DoubtKind>,
  targetDoubtKeys: ReadonlySet<string>,
): Map<string, TaintEntry> {
  const declByName = new Map<string, Decl>();
  for (const d of facts.decls) {declByName.set(d.name, d);}
  const outsideByName = new Map<string, Outside>();
  for (const o of facts.outside) {outsideByName.set(o.name, o);}
  const targetUserName = declByName.get(facts.target)?.userName ?? facts.target,

   taint = new Map<string, TaintEntry>();

  for (const [name, doubts] of trust.below) {
    if (doubts.length === 0) {continue;}
    addTaintEntry(
      taint,
      name,
      doubts.map((d) => d.kind),
      doubts.map((d) => doubtKey(d)),
    );
  }

  for (const o of facts.outside) {
    const kinds = new Set<DoubtKind>(),
     keys = new Set<string>();
    for (const ax of o.axioms) {
      if (ax === "sorryAx") {
        kinds.add("sorry");
        if (o.name !== "sorryAx") {
          keys.add(doubtKey({ at: undefined, in: `${o.name} (${o.home})`, kind: "sorry" }));
        }
      } else if (isStandardAxiom(ax)) {continue;}
      else if (isNativeAxiom(ax)) {
        kinds.add("native");
        keys.add(doubtKey({ kind: "native", name: ax }));
      } else {
        kinds.add("axiom");
        keys.add(doubtKey({ kind: "axiom", name: ax }));
      }
    }
    if (kinds.size > 0) {addTaintEntry(taint, o.name, kinds, keys);}
  }

  const directDeclTaint = (d: Decl): { kinds: Set<DoubtKind>; keys: Set<string> } => {
    const kinds = new Set<DoubtKind>(),
     keys = new Set<string>(),
     ownerFallback = d.visible || d.isUserDef ? d.userName : targetUserName;
    for (const s of d.sorries) {
      const kind: "error" | "sorry" = s.synthetic ? "error" : "sorry";
      kinds.add(kind);
      keys.add(doubtKey({ at: s.at, in: s.in ?? ownerFallback, kind }));
    }
    if (d.kind === "axiom") {
      if (d.name === "sorryAx") {
        kinds.add("sorry");
      } else if (!isStandardAxiom(d.name)) {
        const kind: "native" | "axiom" = isNativeAxiom(d.name) ? "native" : "axiom";
        kinds.add(kind);
        keys.add(doubtKey({ kind, name: d.name }));
      }
    }
    return { keys, kinds };
  };

  for (const d of facts.decls) {
    if (d.name === facts.target) {continue;}
    const { kinds, keys } = directDeclTaint(d),
     seen = new Set<string>([d.name]),
     queue: { ref: string; fromHasSorries: boolean }[] = d.uses.map((ref) => ({
      fromHasSorries: d.sorries.length > 0,
      ref,
    }));
    while (queue.length > 0) {
      const item = queue.shift()!,
       {ref} = item;
      if (ref === "sorryAx" && item.fromHasSorries) {continue;}
      if (seen.has(ref) || ref === facts.target) {continue;}
      seen.add(ref);
      const ext = outsideByName.get(ref);
      if (ext) {
        const extTaint = taint.get(ext.name);
        if (extTaint) {
          for (const k of extTaint.kinds) {kinds.add(k);}
          for (const key of extTaint.keys) {keys.add(key);}
        }
        continue;
      }
      const sub = declByName.get(ref);
      if (sub) {
        const subTaint = directDeclTaint(sub);
        for (const k of subTaint.kinds) {kinds.add(k);}
        for (const key of subTaint.keys) {keys.add(key);}
        const subHasSorries = sub.sorries.length > 0;
        for (const next of sub.uses) {
          if (!seen.has(next)) {queue.push({ fromHasSorries: subHasSorries, ref: next });}
        }
      }
    }
    if (kinds.size > 0) {addTaintEntry(taint, d.name, kinds, keys);}
  }

  if (targetDoubtKinds.size > 0) {
    const targetDecl = declByName.get(facts.target);
    if (targetDecl) {
      for (const member of targetDecl.group) {
        if (member !== facts.target && declByName.has(member)) {continue;}
        addTaintEntry(taint, member, targetDoubtKinds, targetDoubtKeys);
      }
    }
  }

  return taint;
}

function findMatchingErrorStep(input: {
  goalId: GoalId;
  allEvents: readonly Event[];
  stepById: ReadonlyMap<StepId, Step>;
  facts: Facts;
}): string | undefined {
  const errorMsgs = input.facts.messages.filter(
    (m) => m.severity === "error" && spanContainsPlace(input.facts.targetSpan, m.at),
  );
  let best: { text: string; size: number } | undefined;

  for (const ev of input.allEvents) {
    if (ev.assigned.length > 0) {continue;}
    if (!ev.before.includes(input.goalId)) {continue;}
    const step = input.stepById.get(ev.step);
    if (!step) {continue;}
    const matchesError = errorMsgs.some((msg) => spanContainsPlace(step.span, msg.at));
    if (!matchesError) {continue;}
    const sz = spanSize(step.span);
    if (!best || sz <= best.size) {
      best = { size: sz, text: step.text };
    }
  }
  return best?.text;
}

function findFailingStep(input: {
  goalId: GoalId;
  allEvents: readonly Event[];
  stepById: ReadonlyMap<StepId, Step>;
  facts: Facts;
}): string | undefined {
  const matched = findMatchingErrorStep(input);
  if (matched !== undefined) {return matched;}

  const errorMsgs = input.facts.messages.filter(
    (m) => m.severity === "error" && spanContainsPlace(input.facts.targetSpan, m.at),
  );
  let best: { text: string; size: number } | undefined;
  for (const ev of input.allEvents) {
    if (ev.assigned.length > 0) {continue;}
    if (ev.before[0] !== input.goalId) {continue;}
    const step = input.stepById.get(ev.step);
    if (!step) {continue;}
    const sz = spanSize(step.span);
    if (!best || sz <= best.size) {
      best = { size: sz, text: step.text };
    }
  }
  if (best) {return best.text;}

  if (errorMsgs.length > 0) {
    const firstLine = errorMsgs[0].text.split(/\r?\n/)[0]?.trim();
    if (firstLine) {return firstLine;}
  }
  return undefined;
}

export function analyzeProofMarks(input: {
  roots: RootBlock[];
  script: Script;
  tree: ProofTree;
  facts: Facts;
  trust: Trust;
}): { roots: RootBlock[]; unattributedDoubt: boolean } {
  const { roots, script, tree, facts, trust } = input,
   goalById = new Map<GoalId, Goal>();
  for (const g of script.goals) {goalById.set(g.id, g);}
  const stepById = new Map<StepId, Step>();
  for (const s of script.steps) {stepById.set(s.id, s);}

  const targetErrorMsgs = facts.messages.filter(
    (m) => m.severity === "error" && spanContainsPlace(facts.targetSpan, m.at),
  ),
   targetDoubts = trust.below.get(facts.target) ?? [],
   targetOwn = trust.own.get(facts.target) ?? [],
   targetDoubtKinds = new Set<DoubtKind>(),
   targetDoubtKeys = new Set<string>(),
   requiredDoubts: Doubt[] = [];
  for (const d of targetDoubts) {
    targetDoubtKinds.add(d.kind);
    targetDoubtKeys.add(doubtKey(d));
    requiredDoubts.push(d);
  }
  for (const p of trust.paths) {
    targetDoubtKinds.add(p.doubt.kind);
    targetDoubtKeys.add(doubtKey(p.doubt));
    requiredDoubts.push(p.doubt);
  }
  if (targetErrorMsgs.length > 0) {targetDoubtKinds.add("error");}

  const allTaint = buildAllTaint(facts, trust, targetDoubtKinds, targetDoubtKeys),
   allEvents: Event[] = [];
  collectEvents(script.events, allEvents);

  const sorrySteps = new Set<StepId>(),
   errorSteps = new Set<StepId>(),
   stepOwnDoubtKeys = new Map<StepId, Set<string>>(),
   recordStepOwnKey = (sid: StepId, key: string): void => {
    const prev = stepOwnDoubtKeys.get(sid);
    if (prev) {prev.add(key);}
    else {stepOwnDoubtKeys.set(sid, new Set([key]));}
  },
   targetDecl = facts.decls.find((d) => d.name === facts.target);
  if (targetDecl) {
    for (const s of targetDecl.sorries) {
      if (!s.at) {continue;}
      const sid = innermostStepAt(script.steps, s.at);
      if (sid === undefined) {continue;}
      if (s.synthetic) {errorSteps.add(sid);}
      else {sorrySteps.add(sid);}
      recordStepOwnKey(
        sid,
        doubtKey({
          at: s.at,
          in: s.in ?? targetDecl.userName,
          kind: s.synthetic ? "error" : "sorry",
        }),
      );
    }
  }
  for (const d of targetOwn) {
    if ((d.kind === "sorry" || d.kind === "error") && d.at) {
      const sid = innermostStepAt(script.steps, d.at);
      if (sid !== undefined) {recordStepOwnKey(sid, doubtKey(d));}
    }
  }
  for (const msg of targetErrorMsgs) {
    const sid = innermostStepAt(script.steps, msg.at);
    if (sid !== undefined) {errorSteps.add(sid);}
  }

  const directCoveredKeys = new Set<string>(),

   visit = (block: Block): Block => {
    const marks = new Set(block.marks),
     restsOnKinds = new Set<DoubtKind>(block.restsOnKinds);
    let {errorLabel} = block;
    const visitedInto = block.into.map(visit),
     childHasError = visitedInto.some((c) => c.marks.has("error"));

    for (const sid of block.steps) {
      if (sorrySteps.has(sid)) {marks.add("sorry");}
      if (errorSteps.has(sid) && !childHasError) {
        marks.add("error");
        if (errorLabel === undefined) {
          const step = stepById.get(sid);
          if (step) {errorLabel = step.text;}
        }
      }
      const ownKeys = stepOwnDoubtKeys.get(sid);
      if (ownKeys) {for (const k of ownKeys) {directCoveredKeys.add(k);}}
    }

    const lastGoal = goalById.get(block.last);
    if (block.into.length === 0 && lastGoal) {
      const closedByStep = tree.closes.has(block.last);
      if (closedByStep) {
        if (lastGoal.closedBy === "sorry") {marks.add("sorry");}
        else if (lastGoal.closedBy === "error") {marks.add("error");}
      } else {
        const matchedError = findMatchingErrorStep({
          allEvents,
          facts,
          goalId: lastGoal.id,
          stepById,
        });
        if (matchedError !== undefined) {
          marks.add("error");
          errorLabel ??= matchedError;
        } else if (lastGoal.closedBy === "error") {
          marks.add("error");
          errorLabel ??= findFailingStep({
            allEvents,
            facts,
            goalId: lastGoal.id,
            stepById,
          });
        } else if (lastGoal.final === "open") {
          marks.add("open");
        } else if (lastGoal.closedBy === "sorry") {
          marks.add("sorry");
        }
      }
    }

    const hasOwnSorryOrError = marks.has("sorry") || marks.has("error");
    for (const sid of block.steps) {
      const step = stepById.get(sid);
      if (!step) {continue;}
      for (const name of step.names) {
        if (name === "sorryAx" && hasOwnSorryOrError) {continue;}
        const entry = allTaint.get(name);
        if (entry && entry.kinds.size > 0) {
          marks.add("restsOn");
          for (const k of entry.kinds) {restsOnKinds.add(k);}
          for (const key of entry.keys) {directCoveredKeys.add(key);}
        }
      }
    }

    return {
      ...block,
      errorLabel,
      into: visitedInto,
      marks,
      restsOnKinds,
    };
  },

   directMarked = roots.map(({ root, block }) => ({ block: visit(block), root })),

   targetHasDoubt = trust.paths.length > 0 || targetDoubts.length > 0,
   targetHasError = targetErrorMsgs.length > 0,
   unattributedErrors = targetErrorMsgs.filter(
    (m) => innermostStepAt(script.steps, m.at) === undefined,
  ),
   anyDirectMark = directMarked.some((r) => hasSubtreeMark(r.block)),

   missingDoubt = requiredDoubts.some((d) => !directCoveredKeys.has(doubtKey(d))),
   unattributedDoubt =
    unattributedErrors.length > 0 ||
    ((targetHasDoubt || targetHasError) && !anyDirectMark) ||
    ((targetHasDoubt || targetHasError) && script.partial === true) ||
    missingDoubt;

  if ((targetHasDoubt || targetHasError) && !anyDirectMark) {
    const firstError =
      unattributedErrors[0]?.text.split(/\r?\n/)[0]?.trim() ??
      targetErrorMsgs[0]?.text.split(/\r?\n/)[0]?.trim(),
     outRoots = directMarked.map(({ root, block }) => {
      const marks = new Set(block.marks),
       restsOnKinds = new Set<DoubtKind>(block.restsOnKinds);
      let {errorLabel} = block;
      if (targetHasError || targetOwn.some((d) => d.kind === "error")) {
        marks.add("error");
        errorLabel ??= firstError;
      } else if (targetOwn.some((d) => d.kind === "sorry")) {
        marks.add("sorry");
      } else {
        marks.add("restsOn");
        for (const d of targetDoubts) {restsOnKinds.add(d.kind);}
        if (restsOnKinds.size === 0) {
          for (const p of trust.paths) {restsOnKinds.add(p.doubt.kind);}
        }
      }
      return {
        block: {
          ...block,
          errorLabel,
          marks,
          restsOnKinds,
        },
        root,
      };
    });
    return { roots: outRoots, unattributedDoubt };
  }

  return { roots: directMarked, unattributedDoubt };
}

export function markBlocks(input: {
  roots: RootBlock[];
  script: Script;
  tree: ProofTree;
  facts: Facts;
  trust: Trust;
}): RootBlock[] {
  return analyzeProofMarks(input).roots;
}
