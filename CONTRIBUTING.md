# Contributing

Rule IDs and normative keywords are defined in `AGENTS.md`. These conventions are recorded here under `DOC-2`.

## Development

- **DEV-1 Specs are the source of truth.** You MUST follow OpenSpec via `vpr openspec`; specs are the source of truth.
- **DEV-2 TDD.** Failing test first, smallest fix, then refactor.
- **DEV-3 Vertical slices.** You SHOULD prefer focused vertical slices.
- **DEV-4 Stack.** You MUST use Astro, Tailwind 4, shadcn/ui, and `satteri` for Markdown. `vpr test:markdown-dependencies` rejects unified, remark, and rehype.
- **DEV-5 Semantic HTML.** You SHOULD prefer semantic HTML and native browser features; add JS only when needed.
- **DEV-8 Least additive change.** In code and docs, prefer delete to rewrite and rewrite to add. A deletion that changes behavior, drops coverage, or removes undocumented code MUST be justified like an addition. `src/content` is out of scope.

## Package managers

- **PKG-1** You MUST use Vite+ commands (`vp install`, `vp add`, `vpr <script>`, `vpx`), not `npm`/`npx`; omit versions, especially `@latest`.
- **PKG-2** You MUST use Vite+ for Cargo/Python deps: `vp add crate:<name>` / `vp add pypi:<name>`.

## UX and content

- **UX-1** Pages MUST stay responsive, keyboard-operable, with visible focus, meaningful alt text, and no overflow.
- **UX-2** Wide code and tables MUST sit in scroll regions; code and image ratios MUST be preserved.
- **UX-3** Archive lookups MUST stay user-initiated; `tests/e2e/archive-links.spec.ts` rejects auto-probe and retry.
- **UX-4** Status and server identity MUST be truthful; you MUST NOT forge fingerprints.
- **UX-5** Local and test builds MAY include `tests/fixtures/posts/`; production builds MUST exclude fixture posts.
