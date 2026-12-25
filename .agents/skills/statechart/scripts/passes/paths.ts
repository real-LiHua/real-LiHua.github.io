import { hasRule, must, stateKey } from '../ir.ts';
import type { Bug, Graph, Lasso, PathStep, Rule, Step, Trace, TraceState, Vars } from '../ir.ts';

export function pathGraph(names: string[]) {
  const graph: Graph = { states: new Map(), steps: [] },
   ids = new Map<string, string>(),
   taken = new Map<string, Step>(),
   idOf = (vars: Vars | undefined, start: boolean) => {
    if (!vars) {throw new Error("TLC's trace has a state with no values.");}
    const k = stateKey(names.map((name) => vars[name]));
    let id = ids.get(k);
    if (id === undefined) {
      ids.set(k, (id = String(ids.size)));
      graph.states.set(id, { breaks: [], start, vars });
    } else if (start) {must(graph.states, id).start = true;}
    return id;
  },
   route = (seq: { action: string; vars: Vars | undefined }[]) => {
    const start = idOf(seq[0].vars, true),
     path: PathStep[] = [];
    let from = start;
    for (let i = 1; i < seq.length; i++) {
      const { action } = seq[i],
       to = idOf(seq[i].vars, false),
       k = `${from} ${to} ${action}`;
      let step = taken.get(k);
      if (!step) {
        taken.set(k, (step = { action, from, to }));
        graph.steps.push(step);
      }
      path.push({ action, state: to, step });
      from = to;
    }
    return { path, start };
  };
  return {
    bug: (rule: Rule, trace: TraceState[]): Bug => {
      if (trace.length === 0) {throw new Error(`TLC's trace for ${rule.name} has no states.`);}
      const bug = { rule, ...route(trace) },
       end = must(graph.states, bug.path.at(-1)?.state ?? bug.start);
      if (!hasRule(end.breaks, rule)) {end.breaks.push(rule);}
      return bug;
    },
    graph,
    lasso: ({ seq, loop }: Trace): Lasso | undefined =>
      seq.length > 0 ? { ...route(seq), loop, stutters: loop === seq.length - 1 } : undefined,
  };
}
