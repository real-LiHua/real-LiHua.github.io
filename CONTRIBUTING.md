# Contributing

The key words "MUST", "MUST NOT", "SHOULD", "SHOULD NOT", "MAY" follow BCP 14 (RFC 2119 / RFC 8174). Rule IDs are stable references for review and violation reports. These conventions are recorded here under `DOC-2` in `AGENTS.md`.

## Development

- **DEV-1 Specs are the source of truth.** You MUST follow OpenSpec via `pnpm run openspec`; specs are the source of truth.
- **DEV-2 TDD.** Failing test first, smallest fix, then refactor.
- **DEV-3 Vertical slices.** You SHOULD prefer focused vertical slices.
- **DEV-4 Stack.** You MUST use Astro, Tailwind 4, shadcn/ui, `satteri`; you MUST NOT use unified/remark/rehype for Markdown.
- **DEV-5 Semantic HTML.** You SHOULD prefer semantic HTML and native browser features; add JS only when needed.
- **DEV-8 Least additive change.** In code and docs, prefer delete to rewrite and rewrite to add. A deletion that changes behavior, drops coverage, or removes undocumented code MUST be justified like an addition. `src/content` is out of scope.

## Package managers

- **PKG-1** You MUST use `pnpm`, not `npm`; `pnx`, not `npx`; and MUST omit versions, especially `@latest`.
- **PKG-2** You MUST use pnpm for Cargo/Python: `pnpm add crate:<name>` / `pnpm add pypi:<name>`.

## UX and content

- **UX-1** Pages MUST stay responsive, keyboard-operable, with visible focus, meaningful alt text, and no overflow.
- **UX-2** Wide code and tables MUST sit in scroll regions; code and image ratios MUST be preserved.
- **UX-3** Archive lookups MUST stay user-initiated; you MUST NOT auto-probe or retry.
- **UX-4** Status and server identity MUST be truthful; you MUST NOT forge fingerprints.
- **UX-5** Previews and samples MUST be labeled, and MUST NOT be presented as published articles.
