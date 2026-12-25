const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { DATA_MARKER, EXIT_MISSING, LINE, chunk, collectItems, itemBlocks, mergeReplies, parseArgs, unresolvedItems, writePackets } = require("./cross-unit.cjs"),

 finding = (id, file, confidence, extra = {}) => ({
  attacker: "a signed-in user", category: "broken-access-control", confidence, file, fix: "check the owner", id, impact: "reads the data of another user", line: 1, missing_control: "owner check", path: "request -> handler", severity: "high", title: `No owner check in ${file}`, ...extra,
});

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cross-unit-")),
   repo = path.join(dir, "repo");
  fs.mkdirSync(path.join(repo, "src"), { recursive: true });
  for (const f of ["a.py", "b.py"]) {fs.writeFileSync(path.join(repo, "src", f), "def f():\n    return 1\n");}
  const plan = { units: [{ files: ["src/a.py"], id: "u001" }, { files: ["src/b.py"], id: "u002" }] },
   report = {
    commit: "abc1234", findings: [finding("F-0000000001", "src/a.py", "high"), finding("F-0000000002", "src/b.py", "medium")], leads: [{ file: "src/b.py", from: "u001", line: 1, question: "Does b() check the caller?" }], notes: [{ text: "Dropped: x. No evidence that y reaches this code.", unit: "u001" }], open: [{ claim: "if the token has no user id, callers share the entry", decides: "the claims of the token", file: "src/a.py", from: "u001", line: 1, look: "gateway" }], threat_model: null,
  };
  fs.writeFileSync(path.join(dir, "plan.json"), JSON.stringify(plan));
  fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify(report));
  return { dir, plan, repo, report };
}

test("items: findings with an inferred step, leads, open conditions, and notes, in path order", () => {
  const { plan, report } = fixture(),
   items = collectItems(report, plan);
  assert.deepEqual(items.map((i) => i.id).sort(), ["F-0000000002", "L-001", "N-u001", "O-001"]);
  assert.ok(!items.some((i) => i.id === "F-0000000001"), "a finding with confidence high is not an item");
  assert.deepEqual(items.map((i) => i.sort), items.map((i) => i.sort).sort());
});

test("chunk keeps the limits and the order", () => {
  const items = Array.from({ length: 7 }, (_, n) => ({ id: `L-${n}`, record: { q: "x".repeat(10) } }));
  assert.deepEqual(chunk(items, 3, 1e6).map((g) => g.length), [3, 3, 1]);
  assert.deepEqual(chunk(items, 100, 50).map((g) => g.length), [2, 2, 2, 1]);
});

test("step 1 writes prompts with the marker, the index, the items, and the context repositories", () => {
  const { dir, repo } = fixture(),
   ctx = path.join(dir, "gateway");
  fs.mkdirSync(ctx);
  const out = path.join(dir, "x");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo, "--context", ctx, "--budget", "7"]));
  const text = fs.readFileSync(path.join(out, "x001.md"), "utf8");
  assert.ok(text.includes(DATA_MARKER));
  assert.ok(text.indexOf("about 7 tool calls") < text.indexOf(`\n${DATA_MARKER}\n`));
  assert.match(text, /`gateway`: `.*gateway`/);
  assert.match(text, /F-0000000001 high\/high/);
  assert.match(text, /^--- O-001$/m);
  assert.ok(text.split("\n").every((l) => l.length <= 2000), "no line is longer than a read tool shows");
  const items = JSON.parse(fs.readFileSync(path.join(out, "items.json"), "utf8"));
  assert.equal(items.packets.length, 1);
});

test("step 2 merges replies, gives new ids, rejects unknown ids, and names a prompt without a reply", () => {
  const { dir, repo } = fixture(),
   out = path.join(dir, "x");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo, "--max-items", "2"]));
  const replies = path.join(dir, "replies");
  fs.mkdirSync(replies);
  const index = JSON.parse(fs.readFileSync(path.join(out, "items.json"), "utf8"));
  assert.equal(index.packets.length, 2);
  const first = index.packets[0],
   reply = {
    findings: [finding(undefined, "src/b.py", "high", { sources: ["L-001"], title: "Revoked grant still refreshes" })],
    groups: [{ ids: ["F-0000000001", "F-0000000002"], root_cause: "one owner check", severity: "high" }, { ids: ["F-0000000001"] }],
    resolutions: [
      ...first.items.map((id) => ({ claim: "c", decides: "the claims of the token", id, reason: "the token is minted elsewhere", verdict: "unresolved" })),
      { id: "L-999", verdict: "defect" }, { id: "F-0000000001", verdict: "maybe" },
    ],
  };
  delete reply.findings[0].id;
  fs.writeFileSync(path.join(replies, `${first.name}.txt`), `Here it is:\n${JSON.stringify(reply)}`);
  const report = path.join(dir, "merged"),
   code = mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", report, "--repo", repo]));
  assert.equal(code, EXIT_MISSING);
  const result = JSON.parse(fs.readFileSync(path.join(report, "cross-unit.json"), "utf8"));
  assert.equal(result.findings.length, 1);
  assert.match(result.findings[0].id, /^X-[0-9a-f]{10}$/);
  assert.deepEqual(result.findings[0].sources, ["L-001"]);
  assert.equal(result.groups.length, 1);
  assert.equal(result.summary.unresolved, first.items.filter((id) => !id.startsWith("N-") || true).length);
  assert.ok(result.summary.rejected >= 3);
  assert.equal(result.missing.length, 1);
  const md = fs.readFileSync(path.join(report, "cross-unit.md"), "utf8");
  assert.match(md, /## Prompts without a reply/);
  assert.match(md, /Decided by: the claims of the token/);
});

test("step 2 reads an opencode event stream as a reply", () => {
  const { dir, repo } = fixture(),
   out = path.join(dir, "x");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo]));
  const replies = path.join(dir, "replies");
  fs.mkdirSync(replies);
  const body = JSON.stringify({ findings: [], groups: [], resolutions: [{ evidence: "src/b.py:1", id: "L-001", reason: "b() checks", verdict: "no-defect" }] }),
   events = [
    { part: { type: "step-start" }, sessionID: "s", type: "step_start" },
    { part: { messageID: "m2", text: body, type: "text" }, sessionID: "s", type: "text" },
    { part: { reason: "stop", type: "step-finish" }, sessionID: "s", type: "step_finish" },
  ];
  fs.writeFileSync(path.join(replies, "x001.jsonl"), events.map((e) => JSON.stringify(e)).join("\n"));
  const code = mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", path.join(dir, "m"), "--repo", repo]));
  assert.equal(code, 0);
  const result = JSON.parse(fs.readFileSync(path.join(dir, "m", "cross-unit.json"), "utf8"));
  assert.deepEqual(result.resolutions.find((r) => r.id === "L-001").verdict, "no-defect");
  assert.ok(result.resolutions.some((r) => r.verdict === "unanswered"), "items without a resolution are named");
});

test("step 2 reads a copilot event stream as a reply", () => {
  const { dir, repo } = fixture(),
   out = path.join(dir, "x");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo]));
  const replies = path.join(dir, "replies");
  fs.mkdirSync(replies);
  const body = JSON.stringify({ findings: [], groups: [], resolutions: [{ evidence: "src/b.py:1", id: "L-001", reason: "b() checks", verdict: "no-defect" }] }),
   events = [
    { data: { turnId: "0" }, type: "assistant.turn_start" },
    { data: { content: body, messageId: "m1" }, type: "assistant.message" },
    { data: { turnId: "0" }, type: "assistant.turn_end" },
    { exitCode: 0, sessionId: "s1", type: "result" },
  ];
  fs.writeFileSync(path.join(replies, "x001.jsonl"), events.map((e) => JSON.stringify(e)).join("\n"));
  const code = mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", path.join(dir, "m"), "--repo", repo]));
  assert.equal(code, 0);
  const result = JSON.parse(fs.readFileSync(path.join(dir, "m", "cross-unit.json"), "utf8"));
  assert.deepEqual(result.resolutions.find((r) => r.id === "L-001").verdict, "no-defect");
});

test("item blocks wrap long text so that a read tool does not cut it", () => {
  const long = `${Array.from({ length: 900 }, (_, n) => `w${n}`).join(" ")  } ${  "z".repeat(1000)  } END`,
   text = itemBlocks([{ id: "N-u001", text: long, unit: "u001" }]);
  assert.ok(text.split("\n").every((l) => l.length <= LINE + 10));
  assert.match(text, /END/);
  assert.equal(text.replaceAll(/\n {2}/g, " ").includes(long.slice(0, 200)), true);
});

test("a second round takes only the unresolved items, with what the first round found", () => {
  const { plan, report } = fixture(),
   items = collectItems(report, plan),
   first = { resolutions: [
    { decides: "the claims of the token, in the issuer", id: "O-001", packet: "x001", reason: "r", verdict: "unresolved" },
    { id: "L-001", packet: "x001", verdict: "no-defect" },
    { claim: "dropped candidate y", decides: "d", id: "N-u001", packet: "x001", verdict: "unresolved" },
    { claim: "a new candidate", decides: "d2", id: "C-1", packet: "x002", verdict: "unresolved" },
  ] },
   round = unresolvedItems(items, first);
  assert.deepEqual(round.map((i) => i.id).sort(), ["C-1", "N-u001", "O-001"]);
  assert.equal(round.find((i) => i.id === "O-001").record.earlier_round.decides, "the claims of the token, in the issuer");
  assert.equal(round.find((i) => i.id === "N-u001").record.candidate, "dropped candidate y");
});

test("lifecycle pass: an inventory prompt, then one prompt for each family of its reply", () => {
  const { dir, repo } = fixture();
  const { LIFECYCLE_MARKER, writeLifecycle } = require("./cross-unit.cjs"),
   inv = path.join(dir, "inv");
  writeLifecycle(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", inv, "--repo", repo, "--lifecycle-inventory"]));
  const text = fs.readFileSync(path.join(inv, "l000.md"), "utf8");
  assert.ok(text.includes(`\n${LIFECYCLE_MARKER}\n`));
  assert.match(text, /F-0000000001/);
  const reply = path.join(dir, "l000.txt");
  fs.writeFileSync(reply, JSON.stringify({ families: [
    { ends: [{ at: "src/a.py:1", op: "revoke" }], grants: "API access", id: "S1", name: "OAuth grant", uses: [{ at: "src/b.py:1", flow: "refresh" }] },
    { grants: "login", id: "S2", name: "session" },
  ] }));
  const states = path.join(dir, "states");
  writeLifecycle(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", states, "--repo", repo, "--lifecycle-states", reply]));
  assert.deepEqual(fs.readdirSync(states).sort(), ["items.json", "s001.md", "s002.md"]);
  const s1 = fs.readFileSync(path.join(states, "s001.md"), "utf8");
  assert.match(s1, /^--- S1$/m);
  assert.match(s1, /ends\.0\.op: revoke/);
  assert.match(s1, /## Attack classes for this pass/);
  assert.match(s1, /\*\*Account lifecycle and identifier reassignment\*\*/);
  const replies = path.join(dir, "lr");
  fs.mkdirSync(replies);
  fs.writeFileSync(path.join(replies, "s001.txt"), JSON.stringify({ findings: [finding(undefined, "src/b.py", "high", { title: "Refresh restores a revoked grant" })], groups: [], resolutions: [{ claim: "c", decides: "d", id: "C-1", verdict: "unresolved" }] }));
  fs.writeFileSync(path.join(replies, "s002.txt"), JSON.stringify({ findings: [], groups: [], resolutions: [] }));
  const code = mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", states, "--replies", replies, "--out", path.join(dir, "lm"), "--repo", repo]));
  assert.equal(code, 0);
  const result = JSON.parse(fs.readFileSync(path.join(dir, "lm", "cross-unit.json"), "utf8"));
  assert.equal(result.findings.length, 1);
  assert.equal(result.summary.unresolved, 1);
});

test("every class block that the lifecycle pass names is in the class files", () => {
  const { LIFECYCLE_CLASSES, lifecycleClasses } = require("./cross-unit.cjs"),
   text = lifecycleClasses();
  for (const [, names] of LIFECYCLE_CLASSES) {for (const name of names) {assert.ok(text.includes(name.replace(/^## /, "")), name);}}
  assert.ok(text.split("\n").every((l) => l.length <= 2000));
});

test("advisories of a deps.json become one item for each package version, product dependencies first", () => {
  const { advisoryItems } = require("./cross-unit.cjs"),
   deps = { advisories: [
    { dev: true, direct: true, ecosystem: "npm", fixed: ["1.0.1"], id: "GHSA-1", package: "lib-a", summary: "s1", symbols: [], version: "1.0.0" },
    { dev: false, direct: true, ecosystem: "npm", fixed: [], id: "GHSA-2", package: "lib-b", summary: "s2", symbols: ["verify"], version: "2.0.0" },
    { dev: false, direct: true, ecosystem: "npm", fixed: ["2.1.0"], id: "GHSA-3", package: "lib-b", summary: "s3", symbols: [], version: "2.0.0" },
  ] },
   items = advisoryItems(deps).sort((a, b) => (a.sort < b.sort ? -1 : 1));
  assert.deepEqual(items.map((i) => i.record.package), ["lib-b", "lib-a"]);
  assert.equal(items[0].record.advisories.length, 2);
  assert.match(items[0].id, /^A-\d{3}$/);
});

test("--known puts earlier new findings in the index, and the merge drops a finding that an earlier round gave", () => {
  const { dir, repo } = fixture(),
   earlier = path.join(dir, "earlier.json"),
   old = finding(undefined, "src/b.py", "high", { id: "X-0000000001", title: "Revoked grant still refreshes" });
  fs.writeFileSync(earlier, JSON.stringify({ findings: [old], resolutions: [] }));
  const out = path.join(dir, "x");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo, "--known", earlier]));
  assert.match(fs.readFileSync(path.join(out, "x001.md"), "utf8"), /X-0000000001 high\/high/);
  const replies = path.join(dir, "r");
  fs.mkdirSync(replies);
  const again = { ...old };
  delete again.id;
  fs.writeFileSync(path.join(replies, "x001.txt"), JSON.stringify({ findings: [again], groups: [], resolutions: [] }));
  mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", path.join(dir, "m"), "--repo", repo]));
  const result = JSON.parse(fs.readFileSync(path.join(dir, "m", "cross-unit.json"), "utf8"));
  assert.equal(result.findings.length, 0);
  assert.equal(result.summary.repeated, 1);
});

test("round 2: a root-cause group may join findings of the unit review and of an earlier round; an unknown id is rejected; a group of round 1 is not repeated", () => {
  const { dir, repo } = fixture(),
   first = path.join(dir, "round1.json");
  fs.writeFileSync(first, JSON.stringify({ findings: [finding(undefined, "src/b.py", "high", { id: "X-00000000aa", title: "Revoked grant still refreshes" })], groups: [{ ids: ["F-0000000001", "F-0000000002"], root_cause: "one owner check" }], kind: "round1", resolutions: [{ decides: "the claims of the token", id: "O-001", packet: "x001", reason: "r", verdict: "unresolved" }] }));
  const out = path.join(dir, "x2");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo, "--unresolved", first]));
  const replies = path.join(dir, "r2");
  fs.mkdirSync(replies);
  fs.writeFileSync(path.join(replies, "x001.txt"), JSON.stringify({ findings: [], groups: [
    { ids: ["F-0000000001", "X-00000000aa"], root_cause: "the grant and the owner check share one lookup", severity: "high" },
    { ids: ["F-0000000002", "X-00000000bb"], root_cause: "an id that no input has" },
    { ids: ["F-0000000002", "F-0000000001"], root_cause: "one owner check" },
  ], resolutions: [{ evidence: "src/a.py:1", id: "O-001", reason: "read it", verdict: "no-defect" }] }));
  const m = path.join(dir, "m2");
  assert.equal(mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", m, "--repo", repo])), 0);
  const result = JSON.parse(fs.readFileSync(path.join(m, "cross-unit.json"), "utf8"));
  assert.deepEqual(result.groups.map((g) => g.ids), [["F-0000000001", "X-00000000aa"]]);
  assert.equal(result.summary.rejected, 1, "only the group with an unknown id");
  assert.equal(result.summary.repeated_groups, 1);
  assert.match(fs.readFileSync(path.join(m, "cross-unit.md"), "utf8"), /- F-0000000001 \(high\), X-00000000aa \(high\) → high: the grant and the owner check/);
});

test("the merge joins one defect that agents give with other lines and words (sameDefect), and keeps another defect of the file", () => {
  const { dir, repo } = fixture(),
   out = path.join(dir, "x");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo]));
  const replies = path.join(dir, "r");
  fs.mkdirSync(replies);
  const one = (line, severity, title) => { const f = finding(undefined, "src/b.py", "high", { line, severity, title }); delete f.id; return f; };
  fs.writeFileSync(path.join(replies, "x001.txt"), JSON.stringify({ findings: [one(5, "medium", "Revoked grant still refreshes a token"), one(18, "high", "A revoked grant still refreshes"), one(60, "low", "Export has no size limit")], groups: [], resolutions: [] }));
  mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", path.join(dir, "m"), "--repo", repo]));
  const result = JSON.parse(fs.readFileSync(path.join(dir, "m", "cross-unit.json"), "utf8"));
  assert.deepEqual(result.findings.map((f) => [f.line, f.severity, (f.also || []).length]), [[18, "high", 1], [60, "low", 0]]);
  assert.equal(result.summary.same_place, 1);
});

test("the merge keeps one finding for each place, numbers candidate ids by prompt, and writes and reads the second check", () => {
  const { dir, repo } = fixture(),
   out = path.join(dir, "x");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo]));
  const replies = path.join(dir, "r");
  fs.mkdirSync(replies);
  const a = finding(undefined, "src/b.py", "high", { title: "Secrets are read only at start" }),
   b = finding(undefined, "src/b.py", "low", { title: "A rotated secret stays valid until restart" });
  delete a.id; delete b.id;
  fs.writeFileSync(path.join(replies, "x001.txt"), JSON.stringify({ findings: [a, b], groups: [], resolutions: [{ claim: "c", decides: "d", id: "C-1", verdict: "unresolved" }] }));
  const args = ["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", path.join(dir, "m"), "--repo", repo];
  mergeReplies(parseArgs([...args, "--check-packets", path.join(dir, "chk")]));
  let result = JSON.parse(fs.readFileSync(path.join(dir, "m", "cross-unit.json"), "utf8"));
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].severity, "high");
  assert.equal(result.findings[0].also.length, 1);
  assert.ok(result.resolutions.some((r) => r.id === "C-1-x001"));
  const prompt = fs.readFileSync(path.join(dir, "chk", "check-001.md"), "utf8");
  assert.match(prompt, /=== FINDINGS TO CHECK ===/);
  const verdicts = path.join(dir, "v");
  fs.mkdirSync(verdicts);
  fs.writeFileSync(path.join(verdicts, "check-001.txt"), JSON.stringify({ verdicts: [{ id: result.findings[0].id, reason: "read it", severity: "high", verdict: "confirmed" }] }));
  mergeReplies(parseArgs([...args, "--verdicts", verdicts]));
  result = JSON.parse(fs.readFileSync(path.join(dir, "m", "cross-unit.json"), "utf8"));
  assert.equal(result.second_check.confirmed, 1);
  assert.equal(result.findings[0].check.verdict, "confirmed");
});

test("entry groups: a control that most peers have and one lacks, and one that only one has, are outliers", () => {
  const { entryGroups } = require("./cross-unit.cjs"),
   e = (id, controls, kind = "cookie-session state change", route = "POST /x") => ({ at: "src/a.py:1", controls, id, kind, route }),
   groups = entryGroups([
    e("E1", { authentication: "a:1", csrf_origin: "a:2" }), e("E2", { authentication: "a:1", csrf_origin: "a:3" }),
    e("E3", { authentication: "a:1", csrf_origin: "a:4" }), e("E4", { authentication: "a:1", csrf_origin: null, rate_limit: "a:9" }),
    e("R1", { authentication: "a:1" }, "public read", "GET /r"), e("R2", { authentication: "a:1" }, "public read", "GET /s"),
  ]);
  assert.equal(groups.length, 1, "a read-only group without outliers is not sent");
  const out = groups[0].outliers.map((o) => `${o.entry} ${o.kind} ${o.control}`).sort();
  assert.deepEqual(out, ["E4 missing csrf_origin", "E4 only rate_limit"]);
});

test("entry pass and variants write prompts with the classes; variants skip refuted findings", () => {
  const { dir, repo } = fixture();
  const { writeEntry, writeVariants, ENTRY_MARKER } = require("./cross-unit.cjs"),
   reply = path.join(dir, "e001.txt");
  fs.writeFileSync(reply, JSON.stringify({ entries: [1, 2, 3, 4].map((i) => ({ at: "src/a.py:1", controls: { csrf_origin: i < 4 ? "src/a.py:2" : null }, id: `E${i}`, kind: "form post", route: `POST /p${i}` })) }));
  const g = path.join(dir, "g");
  writeEntry(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", g, "--repo", repo, "--entry-groups", reply]));
  const text = fs.readFileSync(path.join(g, "g001.md"), "utf8");
  assert.ok(text.includes(`\n${ENTRY_MARKER}\n`));
  assert.match(text, /E4: missing csrf_origin \(3 of 4 peers have it\)/);
  assert.match(text, /\*\*Absent and uneven controls\*\*/);
  const report = JSON.parse(fs.readFileSync(path.join(dir, "findings.json"), "utf8"));
  report.findings[0].check = { verdict: "refuted" };
  fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify(report));
  const v = path.join(dir, "v");
  writeVariants(parseArgs(["--report", path.join(dir, "findings.json"), "--out", v, "--repo", repo, "--variants"]));
  const files = fs.readdirSync(v).filter((f) => f.endsWith(".md"));
  assert.deepEqual(files, ["v001.md"], "the refuted high finding has no prompt; the other high has one");
  assert.match(fs.readFileSync(path.join(v, "v001.md"), "utf8"), /F-0000000002/);
});

test("variants: confirmed findings of medium or above and unchecked high ones, by severity then confidence, at most --max-variants", () => {
  const { dir, repo } = fixture();
  const { writeVariants, VARIANTS } = require("./cross-unit.cjs");
  assert.deepEqual([VARIANTS.severity, VARIANTS.prompts], ["medium", 10]);
  const ok = (severity) => ({ severity, verdict: "confirmed" }),
   findings = [
    finding("F-000000000a", "src/a.py", "low", { check: ok("medium"), severity: "medium" }),
    finding("F-000000000b", "src/a.py", "high", { check: ok("medium"), severity: "medium" }),
    finding("F-000000000c", "src/a.py", "high", { severity: "medium" }),
    finding("F-000000000d", "src/a.py", "high", { severity: "high" }),
    finding("F-000000000e", "src/a.py", "high", { check: { severity: "high", verdict: "unclear" }, severity: "high" }),
    finding("F-000000000f", "src/a.py", "medium", { check: ok("critical"), severity: "low" }),
    finding("F-0000000010", "src/a.py", "high", { check: ok("low"), severity: "low" }),
    finding("F-0000000011", "src/a.py", "high", { check: { severity: "high", verdict: "primitive" }, severity: "critical" }),
  ],
   report = { ...JSON.parse(fs.readFileSync(path.join(dir, "findings.json"), "utf8")), findings };
  fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify(report));
  const run = (out, extra = []) => {
    writeVariants(parseArgs(["--report", path.join(dir, "findings.json"), "--out", path.join(dir, out), "--repo", repo, "--variants", ...extra]));
    return JSON.parse(fs.readFileSync(path.join(dir, out, "items.json"), "utf8")).packets.map((p) => p.source);
  };
  // Not: an unchecked medium (c), unclear (e), confirmed low (10), primitive (11). The check's severity ranks f first.
  assert.deepEqual(run("v"), ["F-000000000f", "F-000000000d", "F-000000000b", "F-000000000a"]);
  assert.deepEqual(run("v2", ["--max-variants", "2"]), ["F-000000000f", "F-000000000d"]);
  assert.deepEqual(run("v3", ["--variant-severity", "high"]), ["F-000000000f", "F-000000000d"]);
  assert.deepEqual(run("v4", ["--variant-severity", "low"]), ["F-000000000f", "F-000000000d", "F-000000000b", "F-000000000a", "F-0000000010"]);
  // Items.json names the floor, so that the final report applies the same rule (variantFindings).
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "v3", "items.json"), "utf8")).severity, "high");
  const { variantFindings } = require("./cross-unit.cjs");
  assert.deepEqual(variantFindings(findings).map((x) => x.id).sort(), ["F-000000000a", "F-000000000b", "F-000000000d", "F-000000000f"]);
});

test("a candidate id with another letter (R-1) is read as a candidate, not rejected", () => {
  const { dir, repo } = fixture(),
   out = path.join(dir, "x");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo]));
  const replies = path.join(dir, "r");
  fs.mkdirSync(replies);
  fs.writeFileSync(path.join(replies, "x001.txt"), JSON.stringify({ findings: [], groups: [], resolutions: [{ claim: "c", evidence: "src/a.py:1", id: "R-1", reason: "r", verdict: "no-defect" }] }));
  mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", path.join(dir, "m"), "--repo", repo]));
  const result = JSON.parse(fs.readFileSync(path.join(dir, "m", "cross-unit.json"), "utf8"));
  assert.ok(result.resolutions.some((r) => r.id === "C-1-x001" && r.verdict === "no-defect"));
  assert.equal(result.summary.rejected, 0);
});

// Lens 2 and lens 3 read git and the documents of a checkout. The tests must not read the git configuration of the machine.
// An empty file, not os.devNull: Git for Windows cannot read \\.\nul as a config file.
process.env.GIT_CONFIG_GLOBAL = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gitconfig-")), "config");
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, "");
process.env.GIT_CONFIG_NOSYSTEM = "1";

function gitRepo(dir, commits) {
  const { execFileSync } = require("node:child_process"),
   run = (...args) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { stdio: "ignore" });
  fs.mkdirSync(dir, { recursive: true });
  run("init", "--quiet", "-b", "main");
  for (const [message, files] of commits) {
    for (const [name, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), content);
    }
    run("add", "-A");
    run("commit", "--quiet", "--allow-empty", "-m", message);
  }
  return dir;
}

test("lens 2: commits that name a security fix become history items in variant prompts; a dependency update or a docs-only commit does not", () => {
  const { dir } = fixture(),
   repo = gitRepo(path.join(dir, "hist"), [
    ["Add profile page", { "src/profile.js": "function show(name) { el.innerHTML = name; }\n" }],
    ["Fix stored XSS in the profile page", { "src/profile.js": "function show(name) { el.textContent = name; }\n" }],
    ["Update security notes", { "README.md": "notes\n" }],
    ["Bump lodash to 4.17.21 (security)", { "package.json": "{}\n" }],
    ["Rename a variable", { "src/profile.js": "function show(value) { el.textContent = value; }\n" }],
  ]);
  const { historySeeds, writeHistory } = require("./cross-unit.cjs"),
   seeds = historySeeds(repo);
  assert.equal(seeds.commits, 5);
  assert.deepEqual(seeds.seeds.map((s) => s.record.subject), ["Fix stored XSS in the profile page"]);
  const h = seeds.seeds[0].record;
  assert.equal(h.id, "H-001");
  assert.equal(h.files, "src/profile.js");
  assert.ok(h.diff.includes("file src/profile.js"));
  assert.ok(h.diff.some((l) => l.startsWith("+") && l.includes("textContent")));
  const out = path.join(dir, "h");
  writeHistory(parseArgs(["--report", path.join(dir, "findings.json"), "--out", out, "--repo", repo, "--history"]));
  const text = fs.readFileSync(path.join(out, "h001.md"), "utf8");
  assert.ok(text.includes(`\n${DATA_MARKER}\n`));
  assert.match(text, /^# Variant search for one defect/);
  assert.match(text, /## Your defect\n\nHistory items: 1 commits/);
  assert.match(text, /^--- H-001$/m);
  assert.match(text, /\*\*Absent and uneven controls\*\*/);
  const items = JSON.parse(fs.readFileSync(path.join(out, "items.json"), "utf8"));
  assert.equal(items.kind, "history");
  assert.deepEqual(items.packets, [{ items: [], name: "h001", sources: ["H-001"] }]);
  // A finding of the agent keeps the history item as its source.
  const replies = path.join(dir, "hr");
  fs.mkdirSync(replies);
  const f = finding(undefined, "src/profile.js", "high", { sources: ["H-001"], title: "Stored XSS in the settings page" });
  delete f.id;
  fs.writeFileSync(path.join(replies, "h001.txt"), JSON.stringify({ findings: [f], groups: [], resolutions: [] }));
  assert.equal(mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", path.join(dir, "hm"), "--repo", repo])), 0);
  const result = JSON.parse(fs.readFileSync(path.join(dir, "hm", "cross-unit.json"), "utf8"));
  assert.equal(result.kind, "history");
  assert.deepEqual(result.findings[0].sources, ["H-001"]);
});

test("lens 2: at most 15 commits in 3 prompts of 5; a snapshot of one commit gets no prompt and a reason", () => {
  const { dir } = fixture(),
   commits = Array.from({ length: 20 }, (_, i) => [`Fix SSRF in fetcher ${i}`, { [`src/f${i}.py`]: `def f${i}():\n    return ${i}\n` }]),
   repo = gitRepo(path.join(dir, "many"), commits);
  const { HISTORY, writeHistory } = require("./cross-unit.cjs"),
   out = path.join(dir, "h");
  writeHistory(parseArgs(["--report", path.join(dir, "findings.json"), "--out", out, "--repo", repo, "--history"]));
  const items = JSON.parse(fs.readFileSync(path.join(out, "items.json"), "utf8"));
  assert.equal(items.packets.length, HISTORY.prompts);
  assert.deepEqual(items.packets.map((p) => p.sources.length), [5, 5, 5]);
  assert.equal(items.history.seeds, HISTORY.commits);
  assert.match(fs.readFileSync(path.join(out, "h001.md"), "utf8"), /subject: Fix SSRF in fetcher 19/, "the most recent first");
  const snapshot = gitRepo(path.join(dir, "snap"), [["Import", { "SECURITY.md": "fix security\n", "src/a.py": "x = 1\n" }]]),
   none = path.join(dir, "none");
  assert.equal(writeHistory(parseArgs(["--report", path.join(dir, "findings.json"), "--out", none, "--repo", snapshot, "--history"])), 0);
  assert.deepEqual(fs.readdirSync(none), ["items.json"]);
  const empty = JSON.parse(fs.readFileSync(path.join(none, "items.json"), "utf8"));
  assert.deepEqual([empty.packets, empty.history.reason], [[], "no history (one commit)"]);
  // A shallow clone of a longer history gives its own reason.
  const shallow = path.join(dir, "shallow");
  require("node:child_process").execFileSync("git", ["clone", "-q", "--depth", "1", `file://${repo}`, shallow], { stdio: "ignore" });
  assert.deepEqual(require("./cross-unit.cjs").historySeeds(shallow), { commits: 1, reason: "shallow clone", seeds: [] });
  assert.throws(() => parseArgs(["--report", "r", "--out", "o"]), /step 1 needs --plan/);
  assert.throws(() => writeHistory(parseArgs(["--report", path.join(dir, "findings.json"), "--out", none, "--history"])), /--history needs --repo/);
});

test("lens 3: the security statements of the documents become I- items of round 1, divided among the prompts", () => {
  const { dir, repo } = fixture();
  fs.writeFileSync(path.join(repo, "SECURITY.md"), "# Security\n\n- Every query must be scoped to exactly one tenant.\n- A plain bullet about style.\n\n```\nThe code block must never be read as a token statement.\n```\n");
  fs.mkdirSync(path.join(repo, "docs"));
  fs.writeFileSync(path.join(repo, "docs", "design.md"), "# Design\n\nA session token is never written to the log, and\nan expired session is always rejected. It is fast.\n");
  fs.writeFileSync(path.join(repo, "README.md"), "# Demo\n\n## Usage\n\nYou must always pass a token to init.\n\n## Security\n\nOnly admins can delete an account.\n");
  const { statedInvariants } = require("./cross-unit.cjs"),
   stated = statedInvariants(repo);
  assert.deepEqual(stated.map((s) => [s.id, s.record.file, s.record.line, s.record.statement]), [
    ["I-001", "SECURITY.md", 3, "Every query must be scoped to exactly one tenant."],
    ["I-002", "docs/design.md", 3, "A session token is never written to the log, and an expired session is always rejected."],
    ["I-003", "README.md", 9, "Only admins can delete an account."],
  ]);
  const out = path.join(dir, "x");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo, "--max-items", "2"]));
  const items = JSON.parse(fs.readFileSync(path.join(out, "items.json"), "utf8"));
  assert.equal(items.invariants, 3);
  assert.equal(items.packets.length, 2, "the I- items add no prompt");
  const ids = items.packets.flatMap((p) => p.items.filter((id) => id.startsWith("I-")));
  assert.deepEqual(ids, ["I-001", "I-002", "I-003"]);
  assert.ok(items.packets.every((p) => p.items.some((id) => id.startsWith("I-"))), "each prompt holds a part of them");
  assert.match(fs.readFileSync(path.join(out, "x001.md"), "utf8"), /^--- I-001\nfile: SECURITY\.md\nline: 3\nstatement: Every query must be scoped/m);
  // An I- item that round 1 leaves unresolved goes to round 2; an unanswered one is named.
  const replies = path.join(dir, "r");
  fs.mkdirSync(replies);
  fs.writeFileSync(path.join(replies, "x001.txt"), JSON.stringify({ findings: [], groups: [], resolutions: [{ decides: "the tenant filter of the gateway", id: "I-001", reason: "r", verdict: "unresolved" }] }));
  fs.writeFileSync(path.join(replies, "x002.txt"), JSON.stringify({ findings: [], groups: [], resolutions: [] }));
  mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", path.join(dir, "m"), "--repo", repo]));
  const first = JSON.parse(fs.readFileSync(path.join(dir, "m", "cross-unit.json"), "utf8"));
  assert.equal(first.resolutions.find((r) => r.id === "I-001").verdict, "unresolved");
  assert.ok(first.resolutions.some((r) => r.id.startsWith("I-") && r.verdict === "unanswered"));
  const r2 = path.join(dir, "x2");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", r2, "--repo", repo, "--unresolved", path.join(dir, "m", "cross-unit.json")]));
  assert.match(fs.readFileSync(path.join(r2, "x001.md"), "utf8"), /^--- I-001$[\s\S]*earlier_round\.decides: the tenant filter of the gateway/m);
});

test("lens 3: at most 30 statements and 4 KB; a repository without such documents gets none", () => {
  const { dir, repo } = fixture();
  const { INVARIANTS, statedInvariants } = require("./cross-unit.cjs");
  assert.deepEqual(statedInvariants(repo), []);
  const lines = Array.from({ length: 60 }, (_, i) => `- Handler ${i} must check the session of the caller before it reads the record ${"x".repeat(40)}.`);
  fs.writeFileSync(path.join(repo, "SECURITY.md"), `${lines.join("\n")}\n`);
  const stated = statedInvariants(repo);
  assert.ok(stated.length > 0 && stated.length <= INVARIANTS.statements);
  assert.ok(stated.reduce((n, s) => n + Buffer.byteLength(s.record.statement), 0) <= INVARIANTS.bytes);
  const many = path.join(dir, "short");
  fs.mkdirSync(many);
  fs.writeFileSync(path.join(many, "SECURITY.md"), Array.from({ length: 60 }, (_, i) => `- Token ${i} must never be logged.`).join("\n"));
  assert.equal(statedInvariants(many).length, INVARIANTS.statements);
});

const LOCKED = { packages: [
  { direct: true, ecosystem: "npm", name: "jose", private: null, version: "5.9.6" },
  { direct: true, ecosystem: "npm", name: "@scope/auth-kit", private: null, version: "2.1.0" },
  { direct: true, ecosystem: "npm", name: "@corp/internal", private: "an .npmrc maps @corp to another registry", version: "1.0.0" },
  { direct: false, ecosystem: "npm", name: "once", private: null, version: "1.4.0" },
  { direct: false, ecosystem: "npm", name: "lodash.merge", private: null, version: "4.6.2" },
  { direct: false, ecosystem: "npm", name: "forwarded", private: null, version: "0.2.0" },
  { direct: true, ecosystem: "go", name: "github.com/caddyserver/caddy/v2", private: null, version: "v2.11.2" },
  { direct: true, ecosystem: "go", name: "stdlib", private: null, version: "1.26.0" },
  { direct: true, ecosystem: "maven", name: "org.yaml:snakeyaml", private: null, version: "2.2" },
], sizes: { "npm jose 5.9.6": 250_000 } };

test("dependency sources: names of locked packages in the text of unresolved items, exact, scoped, Go module paths, and Maven coordinates", () => {
  const { namedPackages, packageIndex } = require("./cross-unit.cjs"),
   index = packageIndex(LOCKED),
   names = (text) => [...namedPackages(text, index)].sort();
  assert.deepEqual(names("the alg check in node_modules/jose/dist/node/cjs/jws/verify.js"), ["jose"]);
  assert.deepEqual(names("whether @scope/auth-kit and @corp/internal verify the audience"), ["@corp/internal", "@scope/auth-kit"]);
  assert.deepEqual(names("github.com/caddyserver/caddy/v2/modules/caddyhttp.MatchPath cleans the path"), ["github.com/caddyserver/caddy/v2"]);
  assert.deepEqual(names("org.yaml:snakeyaml:2.2 loads tags; lodash.merge."), ["lodash.merge", "org.yaml:snakeyaml"]);
  // A name with no scope or separator is also a word: it counts only with a version, in code quotes, or next to a word that names a package.
  assert.deepEqual(names("the token is checked once and jose is fast, and an ingress forwarded it"), []);
  assert.deepEqual(names("the jose library checks the header; `once` wraps it; jose@5.9.6"), ["jose", "once"]);
  assert.deepEqual(names("the stdlib net/http server"), [], "the Go standard library is not a package to fetch");
});

test("dependency sources: a plain English word that is also a package name counts only where the text writes it as a package", () => {
  const { namedPackages, packageIndex } = require("./cross-unit.cjs"),
   index = packageIndex({ packages: ["bindings", "constructs", "signature", "acmecloud", "object_store", "node-jose"].map((name) => ({ ecosystem: "npm", name, private: null, version: "1.0.0" })) }),
   names = (text) => [...namedPackages(text, index)].sort();
  assert.deepEqual(names("check the deployed queue bindings and their permissions"), []);
  assert.deepEqual(names("the billing code constructs a key from the request fields"), []);
  assert.deepEqual(names("whether the handler verifies the signature and the expiry of the link"), []);
  assert.deepEqual(names("whether the deployed Acmecloud gateway or Acmecloud's rate limits stop it"), []);
  assert.deepEqual(names("`bindings` loads the addon; require('constructs'); signature==1.2 in requirements.txt"), ["bindings", "constructs", "signature"]);
  assert.deepEqual(names("use signature::Signer; import bindings"), ["bindings", "signature"]);
  assert.deepEqual(names("from signature import verify; the constructs library; bindings = \"1.5.0\""), ["bindings", "constructs", "signature"]);
  assert.deepEqual(names("constructs@10.3.0 and node_modules/bindings/bindings.js"), ["bindings", "constructs"]);
  assert.deepEqual(names("object_store's builder and node-jose verify"), ["node-jose", "object_store"], "a name with a separator needs no context");
});

test("dependency sources: at most 5 public packages that an item on a critical route names, with the items each decides, the size, and the commands", () => {
  const { DEP_SOURCES, dependencySources, depSourceCommands, depSourceLines } = require("./cross-unit.cjs"),
   resolutions = [
    { claim: "c", decides: "whether the jose library rejects alg none in the token verification", id: "O-001", reason: "r", verdict: "unresolved" },
    { claim: "", decides: "how github.com/caddyserver/caddy/v2/modules/caddyhttp matches an encoded path before the authorization", id: "L-002", reason: "", verdict: "unresolved" },
    { claim: "", decides: "whether @corp/internal checks the tenant", id: "O-003", reason: "", verdict: "unresolved" },
    { claim: "", decides: "whether org.yaml:snakeyaml limits aliases in the build config", id: "N-u004", reason: "", verdict: "unresolved" },
    { claim: "", decides: "the jose library verifies the token", id: "L-005", reason: "", verdict: "no-defect" },
  ],
   plan = dependencySources(resolutions, LOCKED);
  assert.equal(plan.items, 4);
  assert.deepEqual(plan.recommended.map((e) => [e.package, e.critical, e.bytes]), [["github.com/caddyserver/caddy/v2", ["L-002"], null], ["jose", ["O-001"], 250_000]]);
  assert.deepEqual([plan.private, plan.not_critical], [1, 1], "a private package and a package off the critical routes are not recommended");
  const many = dependencySources(Array.from({ length: 8 }, (_, i) => ({ decides: `the session check of pkg${i}-x`, id: `O-${i + 1}`, verdict: "unresolved" })), { packages: Array.from({ length: 8 }, (_, i) => ({ ecosystem: "npm", name: `pkg${i}-x`, private: null, version: "1.0.0" })) });
  assert.equal(many.recommended.length, DEP_SOURCES.packages);
  const commands = depSourceCommands(plan, "/audit/deps/deps.json", { ...LOCKED, sources: { dir: "/audit/deps/src" } }, "/checkout");
  assert.match(commands.sizes, /scan-deps\.cjs --repo \/checkout --out \/audit\/deps\/sizes --sizes --fetch-package github\.com\/caddyserver\/caddy\/v2 --fetch-package jose --yes$/);
  assert.match(commands.fetch, /scan-deps\.cjs --repo \/checkout --out \/audit\/deps\/round2 --fetch-sources \/audit\/deps\/src --fetch-package github\.com\/caddyserver\/caddy\/v2 --fetch-package jose --yes$/);
  const text = depSourceLines(plan, commands).join("\n");
  assert.match(text, /fetching is optional/);
  assert.match(text, /- npm jose@5\.9\.6 \(244 KB\): would decide O-001/);
  assert.match(text, /- go github\.com\/caddyserver\/caddy\/v2@v2\.11\.2 \(size unknown\): would decide L-002/);
  assert.match(text, /ask the user to approve the fetch/);
  assert.equal(depSourceCommands(dependencySources([], LOCKED), "/a/deps.json", LOCKED), null);
});

test("the round-1 merge with --deps names the packages to fetch, and --dep-sources gives the same list from a cross-unit.json", () => {
  const { dir, repo } = fixture(),
   out = path.join(dir, "x");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo]));
  const replies = path.join(dir, "r");
  fs.mkdirSync(replies);
  fs.writeFileSync(path.join(replies, "x001.txt"), JSON.stringify({ findings: [], groups: [], resolutions: [{ decides: "whether the jose library checks the audience of the token", id: "O-001", reason: "r", verdict: "unresolved" }] }));
  const depsFile = path.join(dir, "deps", "deps.json");
  fs.mkdirSync(path.dirname(depsFile));
  fs.writeFileSync(depsFile, JSON.stringify(LOCKED));
  const { spawnSync } = require("node:child_process"),
   cli = (args) => spawnSync(process.execPath, [path.join(__dirname, "cross-unit.cjs"), ...args], { encoding: "utf8" }),
   merged = cli(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", path.join(dir, "m"), "--repo", repo, "--deps", depsFile]);
  assert.equal(merged.status, 0, merged.stderr);
  assert.match(merged.stderr, /Recommended for round 2 \(on a critical route\), at most 5:\n {2}- npm jose@5\.9\.6 \(244 KB\): would decide O-001/);
  assert.match(merged.stderr, /--fetch-sources \S+deps\/src --fetch-package jose --yes/);
  const result = JSON.parse(fs.readFileSync(path.join(dir, "m", "cross-unit.json"), "utf8"));
  assert.deepEqual(result.dependency_sources.recommended.map((e) => e.package), ["jose"]);
  assert.match(fs.readFileSync(path.join(dir, "m", "cross-unit.md"), "utf8"), /## Dependency sources[\s\S]*- npm jose@\u200B?5\.9\.6: would decide O-001\. Size: 244 KB\./);
  const alone = cli(["--report", path.join(dir, "findings.json"), "--unresolved", path.join(dir, "m", "cross-unit.json"), "--dep-sources", depsFile, "--out", path.join(dir, "ds"), "--repo", repo]);
  assert.equal(alone.status, 0, alone.stderr);
  assert.match(alone.stderr, /- npm jose@5\.9\.6 \(244 KB\): would decide O-001/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "ds", "dep-sources.json"), "utf8")).recommended.map((e) => e.package), ["jose"]);
  assert.throws(() => parseArgs(["--report", "r", "--out", "o", "--dep-sources", depsFile]), /--dep-sources needs --unresolved/);
  // Without --deps, the merge says how to get the list.
  const plain = cli(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", path.join(dir, "m2"), "--repo", repo]);
  assert.match(plain.stderr, /give the merge --deps/);
});

test("entry groups: an authorization that reads a field in another form than the router is a form outlier, also alone in its group", () => {
  const { entryGroups } = require("./cross-unit.cjs"),
   groups = entryGroups([{ at: "src/a.py:1", controls: {}, forms: [
    { at: "caddy.json routes[3].match", component: "caddy.json route 3", field: "path", form: "decoded, cleaned", reader: "router" },
    { at: "src/a.py:2", field: "Path", form: "raw", reader: "authorization" },
    { at: "caddy.json routes[3].handle", field: "path", form: "raw", reader: "upstream" },
    { at: "src/a.py:3", field: "host", form: "raw", reader: "authorization" },
    { field: "host", form: "raw", reader: "router" },
    "not a form",
  ], id: "E1", kind: "public unauthenticated read", route: "GET /zones/:id" }]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].outliers, [{ control: "authorization", entry: "E1", field: "path", kind: "form", other: "router (caddy.json route 3) reads decoded, cleaned at caddy.json routes[3].match", reads: "raw at src/a.py:2" }]);
});

test("entry groups read only the replies of a run-agents directory, with no warning, and the prompt shows the form outlier", () => {
  const { dir, repo } = fixture(),
   replies = path.join(dir, "entry-replies");
  fs.mkdirSync(path.join(replies, "raw"), { recursive: true });
  const forms = [{ at: "Caddyfile:4", field: "path", form: "cleaned", reader: "proxy" }, { at: "src/a.py:1", field: "path", form: "raw", reader: "authorization" }];
  fs.writeFileSync(path.join(replies, "e001.txt"), JSON.stringify({ entries: [{ at: "src/a.py:1", controls: {}, forms, id: "E001-1", kind: "token or API-key request", route: "GET /x" }] }));
  fs.writeFileSync(path.join(replies, "run-agents.json"), JSON.stringify({ harness: "opencode" }));
  fs.writeFileSync(path.join(replies, "run-agents.log"), "started\n");
  fs.writeFileSync(path.join(replies, "raw", "e001.jsonl"), "{}\n");
  const { replyFiles } = require("./cross-unit.cjs");
  assert.deepEqual(replyFiles(replies).map((f) => path.basename(f)), ["e001.txt"]);
  const { spawnSync } = require("node:child_process"),
   g = path.join(dir, "g"),
   run = spawnSync(process.execPath, [path.join(__dirname, "cross-unit.cjs"), "--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", g, "--repo", repo, "--entry-groups", replies], { encoding: "utf8" });
  assert.equal(run.status, 0);
  assert.doesNotMatch(run.stderr, /run-agents|not grouped/);
  const text = fs.readFileSync(path.join(g, "g001.md"), "utf8");
  assert.match(text, /- E001-1: form of path: the authorization reads raw at src\/a\.py:1; the proxy reads cleaned at Caddyfile:4/);
  assert.match(text, /^forms\.0\.reader: proxy$/m);
});

test("dependency parsers: at most 3 prompts, for locked public parsers that a finding, lead, or entry point names", () => {
  const { dir, repo } = fixture();
  fs.writeFileSync(path.join(repo, "src", "a.py"), "import yaml\nfrom lxml import etree\n\ndef f(body):\n    return yaml.safe_load(body)\n");
  fs.writeFileSync(path.join(repo, "src", "mail.py"), "import flanker\n");
  const deps = { packages: [
    { direct: true, ecosystem: "pypi", name: "pyyaml", private: null, version: "6.0.1" },
    { direct: true, ecosystem: "pypi", name: "lxml", private: null, version: "5.2.0" },
    { direct: true, ecosystem: "pypi", name: "flanker", private: null, version: "0.9.11" },
    { direct: true, ecosystem: "pypi", name: "requests", private: null, version: "2.32.0" },
    { direct: false, ecosystem: "pypi", name: "defusedxml", private: null, version: "0.7.1" },
    { direct: true, ecosystem: "pypi", name: "bleach", private: "named private by --private", version: "6.0.0" },
  ] },
   depsFile = path.join(dir, "deps.json");
  fs.writeFileSync(depsFile, JSON.stringify(deps));
  const report = JSON.parse(fs.readFileSync(path.join(dir, "findings.json"), "utf8"));
  report.leads.push({ file: "src/other.py", from: "u002", line: 1, question: "Does the defusedxml library limit entity expansion in the upload parser?" });
  fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify(report));
  const { parserCandidates, writeDepParsers, DEP_PARSERS } = require("./cross-unit.cjs"),
   found = parserCandidates(repo, report, deps, []);
  assert.deepEqual(found.map((g) => [g.package, g.kind, g.named_by.join(" ")]), [["lxml", "XML", "F-0000000001 O-001"], ["pyyaml", "YAML", "F-0000000001 O-001"], ["defusedxml", "XML", "L-002"]], "the most items first");
  assert.ok(!found.some((g) => ["flanker", "requests", "bleach"].includes(g.package)), "no item names flanker; requests is not a parser; bleach is private");
  const src = path.join(dir, "src");
  fs.mkdirSync(path.join(src, "pypi-lxml-5.2.0"), { recursive: true });
  const out = path.join(dir, "p");
  assert.equal(writeDepParsers(parseArgs(["--report", path.join(dir, "findings.json"), "--out", out, "--repo", repo, "--dep-parsers", depsFile, "--context", src])), 0);
  const files = fs.readdirSync(out).filter((f) => f.endsWith(".md")).sort();
  assert.ok(files.length <= DEP_PARSERS.prompts);
  assert.deepEqual(files, ["p001.md", "p002.md", "p003.md"]);
  const lxml = files.map((f) => fs.readFileSync(path.join(out, f), "utf8")).find((t) => /^package: lxml$/m.test(t));
  assert.match(lxml, /^# Dependency parser of untrusted input/);
  assert.ok(lxml.includes(`\n${DATA_MARKER}\n`));
  assert.match(lxml, /^used_in: src\/a\.py$/m);
  assert.match(lxml, /^source: \S+pypi-lxml-5\.2\.0$/m);
  const items = JSON.parse(fs.readFileSync(path.join(out, "items.json"), "utf8"));
  assert.equal(items.kind, "dep-parsers");
  assert.deepEqual(items.packets.map((p) => p.sources), [["P-001"], ["P-002"], ["P-003"]]);
  assert.throws(() => writeDepParsers(parseArgs(["--report", path.join(dir, "findings.json"), "--out", out, "--dep-parsers", depsFile])), /--dep-parsers needs --repo/);
});

test("advisories: production dependencies of severity medium or above, or with no severity, by default; 10 package versions in one prompt; --all-advisories takes the rest", () => {
  const { advisorySeverity, chosenAdvisories } = require("./cross-unit.cjs");
  assert.deepEqual(["LOW", "MODERATE", "high", "Critical", "9.8", "3.1", "CVSS:3.1/AV:N/AC:L", null, ""].map(advisorySeverity), ["low", "medium", "high", "critical", "critical", "low", null, null, null]);
  const advisories = [
    ...Array.from({ length: 12 }, (_, i) => ({ dev: false, direct: true, ecosystem: "npm", fixed: [], id: `GHSA-p${i}`, package: `prod-${String(i).padStart(2, "0")}`, severity: i % 2 ? "HIGH" : null, summary: "s", symbols: [], version: "1.0.0" })),
    { dev: false, direct: true, ecosystem: "npm", fixed: [], id: "GHSA-low", package: "prod-low", severity: "LOW", summary: "s", symbols: [], version: "1.0.0" },
    { dev: true, direct: true, ecosystem: "npm", fixed: [], id: "GHSA-dev", package: "dev-tool", severity: "CRITICAL", summary: "s", symbols: [], version: "1.0.0" },
  ],
   picked = chosenAdvisories(advisories);
  assert.deepEqual(picked.left.map((a) => a.id).sort(), ["GHSA-dev", "GHSA-low"]);
  assert.equal(chosenAdvisories(advisories, true).kept.length, 14);
  const { dir } = fixture();
  fs.writeFileSync(path.join(dir, "deps.json"), JSON.stringify({ advisories, packages: [] }));
  const base = ["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--advisories", path.join(dir, "deps.json")];
  writePackets(parseArgs([...base, "--out", path.join(dir, "a")]));
  let items = JSON.parse(fs.readFileSync(path.join(dir, "a", "items.json"), "utf8"));
  assert.deepEqual(items.packets.map((p) => p.items.length), [10, 2]);
  assert.deepEqual(items.advisories, { all: false, items: 12, left_out: 2 });
  const prompt = fs.readFileSync(path.join(dir, "a", "x001.md"), "utf8");
  assert.doesNotMatch(prompt, /dev-tool|prod-low/);
  assert.match(prompt, /severity: HIGH/);
  // --max-items below 10 still applies; above 10 it does not raise the limit.
  writePackets(parseArgs([...base, "--out", path.join(dir, "b"), "--max-items", "40", "--all-advisories"]));
  items = JSON.parse(fs.readFileSync(path.join(dir, "b", "items.json"), "utf8"));
  assert.deepEqual(items.packets.map((p) => p.items.length), [10, 4]);
  assert.deepEqual(items.advisories, { all: true, items: 14, left_out: 0 });
  writePackets(parseArgs([...base, "--out", path.join(dir, "c"), "--max-items", "5"]));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "c", "items.json"), "utf8")).packets.map((p) => p.items.length), [5, 5, 2]);
});

test("chain step: one prompt only with 2 or more primitives, with the primitives and the confirmed findings; a chain is a finding with its links in sources", () => {
  const { writeChains } = require("./cross-unit.cjs"),
   { dir, repo, report } = fixture(),
   primitive = (id, file) => finding(id, file, "high", { check: { reason: "r", severity: "low", verdict: "primitive", would_give: "the records of that user", would_need: "the id of another user" }, title: `Primitive in ${file}` }),
   write = (findings, known = []) => {
    fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify({ ...report, findings }));
    const out = fs.mkdtempSync(path.join(dir, "chains-"));
    writeChains(parseArgs(["--report", path.join(dir, "findings.json"), "--out", out, "--repo", repo, "--chains", ...known.flatMap((k) => ["--known", k])]));
    return { items: JSON.parse(fs.readFileSync(path.join(out, "items.json"), "utf8")), out };
  };
  // One primitive: no prompt, and the reason.
  let { out, items } = write([primitive("F-00000000a1", "src/a.py"), finding("F-00000000a2", "src/b.py", "high", { check: { reason: "x", verdict: "refuted" } })]);
  assert.deepEqual(items.packets, []);
  assert.equal(items.kind, "chains");
  assert.match(items.chains.reason, /^1 primitive; the chain step needs 2$/);
  assert.equal(fs.existsSync(path.join(out, "c001.md")), false);
  // A second primitive in a --known file of a pass: one prompt.
  const known = path.join(dir, "pass.json");
  fs.writeFileSync(known, JSON.stringify({ findings: [primitive("X-00000000b1", "src/b.py")], resolutions: [] }));
  ({ out, items } = write([primitive("F-00000000a1", "src/a.py"), finding("F-00000000a3", "src/a.py", "high", { check: { severity: "high", verdict: "confirmed" }, title: "Confirmed one" }), finding("F-00000000a4", "src/b.py", "high", { title: "Unchecked one" })], [known]));
  assert.deepEqual(items.packets.map((p) => p.name), ["c001"]);
  assert.deepEqual(items.chains, { confirmed: 1, primitives: 2, reason: null });
  const prompt = fs.readFileSync(path.join(out, "c001.md"), "utf8");
  assert.ok(prompt.startsWith("# Chain step of a security audit"));
  assert.match(prompt, /=== CROSS-UNIT DATA ===/);
  const primitives = prompt.slice(prompt.indexOf("## Primitives"), prompt.indexOf("## Confirmed findings"));
  assert.match(primitives, /--- F-00000000a1/);
  assert.match(primitives, /--- X-00000000b1/);
  assert.match(primitives, /check\.would_need: the id of another user/);
  const confirmed = prompt.slice(prompt.indexOf("## Confirmed findings"));
  assert.match(confirmed, /--- F-00000000a3/);
  assert.doesNotMatch(confirmed, /F-00000000a4/);
  assert.doesNotMatch(prompt, /\{\{(SEVERITY|BUDGET)\}\}/);
  // The merge of the reply: the chain keeps the ids of its links in `sources`.
  const replies = path.join(dir, "chain-replies");
  fs.mkdirSync(replies);
  const chain = finding(undefined, "src/a.py", "high", { sources: ["X-00000000b1", "F-00000000a1", "not an id"], title: "Two primitives give the records of another user" });
  delete chain.id;
  fs.writeFileSync(path.join(replies, "c001.txt"), JSON.stringify({ findings: [chain], groups: [], resolutions: [] }));
  mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", path.join(dir, "chain-merge"), "--repo", repo]));
  const result = JSON.parse(fs.readFileSync(path.join(dir, "chain-merge", "cross-unit.json"), "utf8"));
  assert.equal(result.kind, "chains");
  assert.deepEqual(result.findings[0].sources, ["X-00000000b1", "F-00000000a1"]);
});

test("the merge of a pass reads the five verdicts; its report lists primitives and refuted or not-security findings apart from the new findings", () => {
  const { dir, repo } = fixture(),
   out = path.join(dir, "x");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo]));
  const replies = path.join(dir, "r");
  fs.mkdirSync(replies);
  const news = ["a.py", "b.py"].map((f, i) => { const x = finding(undefined, `src/${f}`, "high", { line: 2, title: `New ${i}` }); delete x.id; return x; });
  fs.writeFileSync(path.join(replies, "x001.txt"), JSON.stringify({ findings: news, groups: [], resolutions: [] }));
  const args = ["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", path.join(dir, "m"), "--repo", repo, "--check-severity", "low"];
  mergeReplies(parseArgs([...args, "--check-packets", path.join(dir, "chk")]));
  const ids = JSON.parse(fs.readFileSync(path.join(dir, "m", "cross-unit.json"), "utf8")).findings.map((f) => f.id),
   verdicts = path.join(dir, "v");
  fs.mkdirSync(verdicts);
  fs.writeFileSync(path.join(verdicts, "check-001.txt"), JSON.stringify({ verdicts: [
    { blast_radius: "other-users", id: ids[0], severity: "low", verdict: "primitive", would_give: "the session of the victim", would_need: "a leaked token" },
    { evidence: "src/b.py:2", id: ids[1], reason: "The error ends only the request of the caller.", severity: "low", verdict: "not-security" },
  ] }));
  mergeReplies(parseArgs([...args, "--verdicts", verdicts]));
  const result = JSON.parse(fs.readFileSync(path.join(dir, "m", "cross-unit.json"), "utf8"));
  assert.deepEqual([result.second_check.primitive, result.second_check["not-security"], result.second_check.confirmed], [1, 1, 0]);
  assert.equal(result.findings.find((f) => f.id === ids[0]).check.would_give, "the session of the victim");
  const md = fs.readFileSync(path.join(dir, "m", "cross-unit.md"), "utf8");
  assert.match(md, /^# Cross-unit pass: 0 new findings$/m);
  assert.doesNotMatch(md, /^## New findings$/m);
  assert.match(md, new RegExp(`^## Primitives\\n\\n[^\\n]*\\n\\n- ${ids[0]} \`src/a\\.py:2\` low: New 0\\. Would need: a leaked token\\. Would give: the session of the victim\\.$`, "m"));
  assert.match(md, new RegExp(`^- ${ids[1]} \`src/b\\.py:2\` not-security: New 1\\. The error ends only the request of the caller\\. \\(\`src/b\\.py:2\`\\)$`, "m"));
});

test("scope: each pass prompt names the scope of the audit; the merge drops a new finding at a file outside it and counts it", () => {
  const { dir, repo } = fixture();
  fs.mkdirSync(path.join(repo, "other"));
  fs.writeFileSync(path.join(repo, "other", "c.py"), "def c():\n    return 1\n");
  const report = JSON.parse(fs.readFileSync(path.join(dir, "findings.json"), "utf8"));
  report.scope = ["src"];
  fs.writeFileSync(path.join(dir, "findings.json"), JSON.stringify(report));
  const out = path.join(dir, "x");
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--out", out, "--repo", repo]));
  assert.match(fs.readFileSync(path.join(out, "x001.md"), "utf8"), /^- Scope of the audit: `src`\. Report a finding only at a file in the scope\./m);
  const { writeVariants } = require("./cross-unit.cjs");
  writeVariants(parseArgs(["--report", path.join(dir, "findings.json"), "--out", path.join(dir, "v"), "--repo", repo, "--variants"]));
  assert.match(fs.readFileSync(path.join(dir, "v", "v001.md"), "utf8"), /^- Scope of the audit: `src`\./m);
  const replies = path.join(dir, "r");
  fs.mkdirSync(replies);
  const inside = finding(undefined, "src/b.py", "high", { title: "Revoked grant still refreshes" }),
   outside = finding(undefined, "other/c.py", "high", { title: "Debug route has no check" });
  delete inside.id;
  delete outside.id;
  fs.writeFileSync(path.join(replies, "x001.txt"), JSON.stringify({ findings: [inside, outside], groups: [], resolutions: [] }));
  const m = path.join(dir, "m");
  mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", out, "--replies", replies, "--out", m, "--repo", repo, "--check-packets", path.join(dir, "check"), "--check-severity", "low"]));
  const result = JSON.parse(fs.readFileSync(path.join(m, "cross-unit.json"), "utf8"));
  assert.deepEqual(result.findings.map((f) => f.file), ["src/b.py"]);
  assert.deepEqual(result.out_of_scope.map((f) => f.file), ["other/c.py"]);
  assert.equal(result.summary.out_of_scope, 1);
  assert.match(fs.readFileSync(path.join(m, "cross-unit.md"), "utf8"), /1 new finding is at a file outside the scope of the audit and is dropped/);
  assert.match(fs.readFileSync(path.join(dir, "check", "check-001.md"), "utf8"), /The audit read the directory `src` of this repository\./);
});

test("round 2 of the reachability check: --unresolved with the reachability merge and --advisories gives its unresolved advisory items", () => {
  const { dir, repo } = fixture(),
   deps = path.join(dir, "deps.json");
  fs.writeFileSync(deps, JSON.stringify({ advisories: [
    { dev: false, direct: true, ecosystem: "npm", fixed: [], id: "GHSA-1", package: "lib-a", severity: "HIGH", summary: "s1", symbols: [], version: "1.0.0" },
    { dev: false, direct: true, ecosystem: "npm", fixed: [], id: "GHSA-2", package: "lib-b", severity: "HIGH", summary: "s2", symbols: [], version: "2.0.0" },
  ] }));
  const base = ["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--repo", repo];
  writePackets(parseArgs([...base, "--out", path.join(dir, "reach"), "--advisories", deps]));
  const replies = path.join(dir, "reach-r");
  fs.mkdirSync(replies);
  fs.writeFileSync(path.join(replies, "x001.txt"), JSON.stringify({ findings: [], groups: [], resolutions: [
    { decides: "whether lib-a verify() checks the audience", id: "A-001", reason: "the verify call is in the library", verdict: "unresolved" },
    { evidence: "src/a.py:1", id: "A-002", reason: "not reached", verdict: "no-defect" },
  ] }));
  mergeReplies(parseArgs(["--report", path.join(dir, "findings.json"), "--packets", path.join(dir, "reach"), "--replies", replies, "--out", path.join(dir, "m-reach"), "--repo", repo]));
  const merged = path.join(dir, "m-reach", "cross-unit.json");
  assert.throws(() => writePackets(parseArgs([...base, "--out", path.join(dir, "r2"), "--unresolved", merged])), /merge of the reachability check: give --advisories/);
  writePackets(parseArgs([...base, "--out", path.join(dir, "r2"), "--unresolved", merged, "--advisories", deps]));
  const items = JSON.parse(fs.readFileSync(path.join(dir, "r2", "items.json"), "utf8"));
  assert.equal(items.kind, "round2");
  assert.deepEqual(items.packets.map((p) => p.items), [["A-001"]]);
  assert.ok(items.known.includes(path.resolve(merged)));
  const prompt = fs.readFileSync(path.join(dir, "r2", "x001.md"), "utf8");
  assert.match(prompt, /--- A-001/);
  assert.match(prompt, /whether lib-a verify\(\) checks the audience/);
  assert.doesNotMatch(prompt, /--- A-002/);
});

test("dependency sources in prompts are absolute, with the package/ level of an npm archive; the header says to cite them so", () => {
  const { dir, repo } = fixture(),
   src = path.join(dir, "deps", "src");
  fs.mkdirSync(path.join(src, "npm-lib-a-1.0.0", "package"), { recursive: true });
  fs.writeFileSync(path.join(src, "npm-lib-a-1.0.0", "package", "index.js"), "x\n");
  fs.mkdirSync(path.join(src, "cargo-lib-b-2.0.0", "src"), { recursive: true });
  fs.writeFileSync(path.join(src, "cargo-lib-b-2.0.0", "Cargo.toml"), "x\n");
  const deps = path.join(dir, "deps.json");
  fs.writeFileSync(deps, JSON.stringify({ advisories: ["lib-a 1.0.0 npm", "lib-b 2.0.0 cargo"].map((x, i) => { const [p, v, e] = x.split(" "); return { dev: false, direct: true, ecosystem: e, fixed: [], id: `GHSA-${i}`, package: p, severity: "HIGH", summary: "s", symbols: [], version: v }; }) }));
  writePackets(parseArgs(["--report", path.join(dir, "findings.json"), "--plan", path.join(dir, "plan.json"), "--repo", repo, "--out", path.join(dir, "reach"), "--advisories", deps, "--context", path.relative(process.cwd(), src)]));
  const prompt = fs.readFileSync(path.join(dir, "reach", "x001.md"), "utf8");
  assert.ok(prompt.includes(`source: ${path.join(src, "npm-lib-a-1.0.0", "package")}\n`), prompt);
  assert.ok(prompt.includes(`source: ${path.join(src, "cargo-lib-b-2.0.0")}\n`));
  assert.match(prompt, /Cite a file in one with its absolute path: a relative path is a file of the repository under review\./);
});

test("dependency parsers: an npm package counts as used only where the file imports or requires it, not where a string names it", () => {
  const { parserCandidates } = require("./cross-unit.cjs"),
   repo = fs.mkdtempSync(path.join(os.tmpdir(), "cu-npm-"));
  fs.mkdirSync(path.join(repo, "src"));
  fs.writeFileSync(path.join(repo, "src", "match.ts"), 'type Kind = "header" | "cookie" | "query";\nconst k = { type: "cookie" };\n');
  fs.writeFileSync(path.join(repo, "src", "ua.ts"), 'import { UAParser } from "ua-parser-js";\nconst c = require("cookie/lib");\n');
  const deps = { packages: [
    { direct: true, ecosystem: "npm", name: "cookie", private: null, version: "1.1.1" },
    { direct: true, ecosystem: "npm", name: "ua-parser-js", private: null, version: "2.0.0" },
  ] },
   report = { findings: [finding("F-0000000001", "src/match.ts", "high"), finding("F-0000000002", "src/ua.ts", "high")], leads: [], open: [] },
   found = parserCandidates(repo, report, deps, []),
   byName = Object.fromEntries(found.map((g) => [g.package, g.files]));
  assert.deepEqual(byName["ua-parser-js"], ["src/ua.ts"]);
  assert.deepEqual(byName.cookie, ["src/ua.ts"], "the subpath require counts; the string \"cookie\" in match.ts does not");
});
