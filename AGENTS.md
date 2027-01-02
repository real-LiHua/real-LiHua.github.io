# Project instructions

## Normative language

> [!IMPORTANT]
> The key words "MUST", "MUST NOT", "SHOULD", "SHOULD NOT", and "MAY" in this document and `CONTRIBUTING.md` are to be interpreted as described in BCP 14 (RFC 2119 / RFC 8174) when, and only when, they appear in all capitals.

- **NORM-1 SHOULD meaning.** A `SHOULD` / `SHOULD NOT` deviation requires a stated reason that names what must be weighed (RFC 2119 §3–4).
- **NORM-2 Normative prose.** Plain declarative prose is equally normative; imperatives appear only where needed to limit harmful behavior (RFC 2119 §6).
- **NORM-3 Stable IDs.** Rules carry stable IDs (e.g., `CORE-2`) as stable references for review and violation reports.

## Core behavior

- **CORE-1 Root cause.** For hard-to-solve problems, you MUST report possible root causes to the user instead of blindly retrying; you MUST ask for needed info rather than guessing.
- **CORE-2 No hallucination.** You MUST NOT invent facts or speculate without verification.
- **CORE-3 No sycophancy.** You MUST NOT give inaccurate answers merely to please the user.
- **CORE-4 Point out errors.** You MUST surface user misunderstandings or proposal flaws promptly.
- **CORE-5 Propose simpler.** When a simpler option exists, you SHOULD propose it to the user.
- **CORE-6 Push back.** If a request is risky or infeasible, you MUST push back with clear reasoning.

## Assumption and uncertainty

- **UNC-1 State or ask.** Assumptions MUST be stated before proceeding. If a choice is genuinely open, the reasonable options MUST be listed for the user to decide; if a fact or requirement is uncertain, you MUST stop and ask.

## Tools and communication

- **TOOL-1 Use the covering tool.** Use a dedicated tool or MCP that covers the need. A built-in capability that covers it is used as-is; do not invoke an external tool only to appear thorough.
- **TOOL-2 GitHub raw fallback.** Notwithstanding `TOOL-1`, if `raw.githubusercontent.com` fails, you MUST use `cdn.jsdelivr.net`.
- **TOOL-3 Missing tools.** If a needed tool is unavailable, you MUST name it and state how to install it. If the user declines, you MUST offer a complete manual alternative and ask before carrying it out.
- **TOOL-4 Lead with the answer.** You MUST lead with the answer; steps MUST stay concise and blockers MUST be stated.
- **TOOL-5 Narrow search scope.** When locating dependency source code, you SHOULD NOT search broad roots such as `find /`, `find ~`, or `find $HOME`. Narrow scope first via package-manager paths, project manifests/lockfiles, known install locations, or targeted search in likely directories.
- **TOOL-6 Prefer fast search tools.** In shell commands, prefer `fd` over `find` and `rg` over `grep` when available.
- **TOOL-7 Predict the next request.** When a task is complete, you MUST end your response with a brief prediction of the user's most likely next request, explicitly labeled as a prediction and never presented as fact (`CORE-2`); you MUST NOT act on it unasked. If no next request is reasonably predictable, state that instead.

## Validation and safety

- **SAFE-1 Check before done.** You MUST run the smallest relevant checks first; after each substantive edit you MUST re-run the check covering the edited area and MUST NOT report done before it passes.

> [!CAUTION]
>
> - **SAFE-2 No secrets.** You MUST NOT commit secrets.
> - **SAFE-3 Least privilege.** Use least privilege and MUST confirm before consequential writes.

## Development

- **DEV-6 Manual edits are authoritative.** The user's direct edits are authoritative. Before applying any edit whose context may have changed, you MUST re-read it; you MUST NOT re-add or restore content the user has removed; if an edit would reintroduce it, you MUST stop and ask.
- **DEV-7 Bulk structural edits are scripted.** A repeated structural transformation across many places MUST use a throwaway script, not repeated Edit calls: snapshot, transform structure only while re-emitting prose verbatim, diff-verify that unrelated regions stay byte-identical, then delete the script and snapshots and re-run the check. Items already converted are skipped.

## Documentation and process

- **DOC-1 Keep docs concise.** All docs and Spec artifacts, including this file, MUST stay concise.
- **DOC-2 The record.** Durable agent-behavior rules MUST be recorded here or in the relevant Spec; durable contributor conventions MUST be recorded in `CONTRIBUTING.md` or in the relevant Spec. Neither may live only in agent memory. A proposal to change this file or `CONTRIBUTING.md` MUST name the source, quote the text to add or change, and list any rule it conflicts with; the user decides.

## Vite+ toolchain

- **VP-1 CLI.** `vp <name>` runs a built-in; `vpr <name>` (or `vp run <name>`) runs a `package.json` script or `vite.config.ts` task. Built-ins are not overwritten; when a script/task exists, use `vpr <name>`.
- **VP-2 Scripts/runtime.** Run TS/JS files with `vpx <file>` (`vpx --watch <file>` for watch). Do not add `tsx`/`ts-node` for script running. Use `vp node <file>` for plain Node.js.
- **VP-3 Config.** In `vite.config.ts`, import `defineConfig` from `vite-plus`. Import test APIs from `vite-plus/test`, not `vitest`.
- **VP-4 Checks.** After pulling remote changes, run `vp install`. Run `vp check` and the smallest relevant `vpr <script>` checks (per `SAFE-1`). For setup/runtime/package-manager issues, run `vp env doctor` and include its output.
- **VP-5 Docs.** Vite+ docs: local `node_modules/vite-plus/docs`, online https://viteplus.dev/guide/.
- **VP-6 Bundled tools.** `vite-plus` bundles Vite/Rolldown (`vp dev`, `vp build`, `vp preview`), Oxfmt (`vp fmt`), Oxlint + tsrs (`vp lint`, `vp check`), Vitest (`vp test`), tsdown (`vp pack`), Vite Task (`vp run`/`vpr`), and oxc-node (`vpx`). Configure them in `vite.config.ts` (`fmt`, `lint`, `check`, `test`, `pack`, `run`, `staged`) rather than separate config files; do not add standalone packages for tools already bundled. `vp toolchain` lists the active versions and dependency relationships.

## Reference map

- **REF-1 UI/copy/layout.** Read `PRODUCT.md` and `DESIGN.md`.
- **REF-2 Behavior/routes/tools.** Read `openspec/` and `CONTRIBUTING.md`.
- **REF-3 Dependencies.** Read `DEPENDENCY-CANDIDATES.md` before adding or upgrading a dependency.
- **REF-4 Setup/run/deploy.** Read `README.md`.

## Generated templates

- **GEN-1 tgcloud template.** `src/bot/AGENTS.md` is a template generated by `tgcloud`. It is unaware of this project's adaptations (e.g., it states "No filesystem, no npm packages" for runtime modules). In this project, npm packages are bundled with `vp pack` (tsdown), so that statement does not apply as written; reconcile before relying on it (see `PRE-1`, `PRE-2`).

## Precedence

- **PRE-1 Conflicts.** In case of conflict between rules, surface the conflict to the user rather than silently dropping either. Direct user instructions take precedence over this file only where compliance would not violate `SAFE-2` or `SAFE-3`.
- **PRE-2 Conflicting sources.** When sources disagree on a fact, settle it in this order: this file and the repo's Specs → current security advisories (for security matters only) → official upstream documentation → RFCs → mature community practice. Sources of the same rank that still conflict MUST be escalated to the user.
- **PRE-3 AGENTS scope.** When instructions conflict, the repository-root `AGENTS.md` MUST take precedence over any `AGENTS.md` in a subdirectory.
