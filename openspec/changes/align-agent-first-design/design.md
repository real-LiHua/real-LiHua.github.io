# Design

> **Superseded in part:** `73539e7` removed the `isPreview` flag and the visible preview labels. Fixture posts now stay in local builds as ordinary content and are excluded from production builds when `CI` is set. See `specs/blog-reader-ui/spec.md`.

## Context

See `proposal.md` for motivation and `specs/blog-reader-ui/spec.md` for the behavior contract. `PRODUCT.md` and `DESIGN.md` are the authorities for the target state; the current build and styles drift from them. Preview fixtures stay in the local content collection for human review, but must not become public agent-facing data.

## Goals / Non-Goals

**Goals:**

- One definition of “public post” used by search, sitemap, and WebMCP manifest.
- Server-rendered article structure that agents can read without JavaScript.
- Fail-closed navigation confirmation and bounded interaction state.
- CSS values that match the recorded tokens without inventing new scales.

**Non-Goals:**

- No new routes, endpoints, or mutating tools.
- No change to preview labeling in the human UI or to the local content-collection include rule.
- No dependency upgrades or changes to the font pipeline.

## Decisions

### Filter public posts at every build boundary

Derive a preview route set from frontmatter in `astro.config.ts`, exclude it from the WebMCP manifest and sitemap, and filter `isPreview` entries when building the search index. Keep the defensive filter inside `buildSearchIndex` so a future caller cannot reintroduce the leak.

**Alternative:** Remove preview fixtures from local builds. Rejected: fixtures are needed for human preview and tests; only public machine-readable surfaces must be clean.

### Make the agent-visible structure server-rendered

Emit the article title `id` and topic links in the Astro template, change the search dialog title from `h2` to `p` with the same `id`, and strip stale chrome headings from the generated WebMCP manifest. Client scripts remain enhancement only.

**Alternative:** Add all structure in client JavaScript. Rejected: agents and no-JS readers see the unenhanced HTML.

### Patch WebMCP behavior at injection time

The integration does not expose a confirmation-policy option. Wrap `injectScript` to replace the exact upstream `go_to` block with a fail-closed version, and assert that the expected source text was found so upstream drift fails the build instead of silently restoring unsafe behavior.

**Alternatives:** Editing `node_modules` (non-reproducible) or accepting “when available” behavior (rejected by explicit user decision).

### Confirm proposed test seams before writing tests

Proposed seams:

1. **Build-output seam** — generated search index, sitemap, and WebMCP manifest contain no preview slugs; catches public-surface leaks, misses runtime UI rendering.
2. **SSR DOM seam** — fetched article HTML has ordered title/topics/body and no dialog heading; catches agent-visible structure drift, misses client interaction.
3. **Browser interaction seam** — Playwright drives outline Escape, drag cleanup, and WebMCP tool calls with mocked `modelContext`; catches observable interaction contracts, misses CSS token drift.
4. **Computed-style seam** — Playwright asserts focus offset, code-control ink, heading size, header hover wash, and dark tokens; catches visual drift, misses semantics.

These seams MUST be confirmed before the first failing test is written.

### Centralize interaction cleanup and align CSS tokens

Use one reset function for drag state, add Escape dismissal on the outline panel, clear fallback dialog press state on `pointercancel`/`blur`, remove focus-offset overrides, remove `body { min-width: 20rem }`, and map invented sizes onto the seven recorded type tokens.

**Alternative:** Keep per-handler cleanup and local CSS overrides. Rejected: the audit showed state and token drift accumulate at exactly those sites.

### Raise and reposition code controls on the printed-ink surface

Keep `#e1e4e8` ink on the fixed GitHub Dark block, and use the same ink as a solid 1px boundary for the language badge and copy button with a 10% white fill; hover and focus keep that boundary and raise the fill to 18%. Let short blocks shrink-wrap their code with `width: fit-content; max-width: 100%`, then place the controls at the upper right so they stay close to short code while matching right-handed reading habits. A full-width block put the controls far from short lines, and an upper-left placement was rejected as unfamiliar. A token-aware foreground or translucent boundary was rejected because the user needs the controls to read clearly in light mode against a permanently dark code surface.

## Risks / Trade-offs

- [Upstream `astro-webmcp` injected source changes] → exact-source assertion fails the build and the patch is updated deliberately.
- [Dark `--accent` alignment makes the hover wash brighter] → verify visually in dark mode; any further change requires a `DESIGN.md` amendment.
- [Sitemap filter receives full URLs] → compare pathnames against the preview route set and cover with an artifact test.

## Migration Plan

Rebuild artifacts and verify generated search index, sitemap, and manifest. No content migration; restore behavior by reverting the change if checks fail.
