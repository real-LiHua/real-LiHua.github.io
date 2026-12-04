# Proposal

> **Superseded in part:** `73539e7` removed the `isPreview` flag and the visible preview labels. Fixture posts now stay in local builds as ordinary content and are excluded from production builds when `CI` is set. See `specs/blog-reader-ui/spec.md`.

## Why

The revised `PRODUCT.md` and `DESIGN.md` make AI agents first-class readers, but the implementation still leaks preview fixtures into public machine-readable surfaces, exposes a polluted heading tree, and drifted from several visual and accessibility rules. This change closes those gaps before the next release.

## What Changes

- Exclude preview posts from `/search-index.json`, the WebMCP manifest, and sitemap; keep RSS exclusion and update tests to assert the contract in non-CI builds.
- Make the server-rendered article structure agent-readable: one ordered heading tree scoped to article content, an SSR title anchor, topic links before the body, and a labeled keyboard-scrollable code region.
- Harden WebMCP navigation confirmation: when the browser confirmation hook is absent, fail closed with a Chinese cancellation message instead of navigating.
- Fix interaction and accessibility regressions: Escape dismissal for the outline panel, complete drag-state cleanup, consistent 2px/3px focus rings, and `pointercancel`/`blur` cleanup for outside-press state.
- Align visual tokens and components with `DESIGN.md`: fixed light ink on code controls, headline type token for article headings, header hover wash, documented dark-token alignment to the recorded values, no 20rem `min-width`, and only the seven type-scale sizes.
- Mention no new routes, endpoints, or mutating tools; behavior changes stay within the existing `blog-reader-ui` capability.

## Capabilities

### New Capabilities

- `blog-reader-ui`: Extends the in-progress reader capability with agent-first machine-readable surfaces, SSR article structure, bounded interaction cleanup, and `DESIGN.md` token compliance.

### Modified Capabilities

None.

## Impact

Affects `src/content.config.ts`, `src/pages/search-index.json.ts`, `src/lib/search.ts`, `astro.config.ts`, `src/pages/posts/[slug].astro`, `src/layouts/SiteLayout.astro`, `src/styles/global.css`, the `astro-webmcp` client behavior, and Playwright/unit tests. No dependency changes; no new routes or tools.
