# Tasks

## 1. Public machine-readable surfaces

- [x] 1.1 Add failing tests asserting preview slugs are absent from `search-index.json`, `_webmcp/manifest.json`, and `sitemap-*.xml` in a non-CI build; verify they fail for the intended reason
- [x] 1.2 Implement the shared preview filter and wire it into search index, manifest, and sitemap; verify 1.1 tests pass

## 2. Server-rendered article structure

- [x] 2.1 Add failing SSR DOM tests asserting an article title `id`, topic links before the body, no dialog heading in the article outline, and manifest headings from article content only; verify they fail
- [x] 2.2 Emit the title anchor and topic links in the Astro template, demote the dialog title, and filter stale manifest headings; verify 2.1 tests pass

## 3. WebMCP fail-closed navigation

- [x] 3.1 Add a failing browser test that mocks `modelContext` without `requestUserInteraction` and asserts `go_to` returns cancelled without navigation; verify it fails
- [x] 3.2 Patch the injected WebMCP client with an exact-source assertion and fail-closed confirmation; verify 3.1 passes and a build with changed upstream source fails explicitly

## 4. Interaction cleanup

- [x] 4.1 Add failing browser tests for outline Escape dismissal, drag state reset after pointer loss, and fallback dialog `pointercancel` cleanup; verify they fail
- [x] 4.2 Implement centralized drag reset, Escape handling, and dialog pointer cancellation cleanup; verify 4.1 tests pass

## 5. Design-system token alignment

- [x] 5.1 Add failing computed-style tests for 2px/3px focus rings, fixed light code-control ink, headline article headings, header hover wash, dark token values, and no `body` min-width; verify they fail
- [x] 5.2 Apply the `DESIGN.md` token and type-scale changes; verify 5.1 tests pass

## 6. Integration verification

- [x] 6.1 Run `pnpm test:unit`, `pnpm test`, `pnpm check`, and `pnpm lint:md`; verify all pass
- [x] 6.2 Rebuild artifacts and verify generated search index, sitemap, and manifest contain no preview slugs or dialog headings
