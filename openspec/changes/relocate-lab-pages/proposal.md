# Proposal

> **Supersedes:** the `/test/group-popup/` and `/test/auto-import/` paths in
> `add-test-popup-page` and `add-mdx-auto-import`.

## Why

`src/pages/test/` was skipped by default `modern-web-guidance legacy-scan`
because its directory blacklist contains `test`. Moving the two lab pages to
`src/pages/lab/` brings them into the default scan; that surfaced one real
legacy click listener that closed the dialog imperatively.

## What Changes

- Move `src/pages/test/` to `src/pages/lab/` so the routes are
  `/lab/group-popup/` and `/lab/auto-import/`.
- Update navigation, e2e specs, `README.md`, and `PRODUCT.md` to the new paths.
- Replace the dialog close click listener with declarative
  `commandfor`/`command="close"`, keeping a feature-guarded fallback for
  browsers without Invoker Commands.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `test-popup-page`: route `/lab/group-popup/` and declarative dialog closing.
- `mdx-auto-import`: demo page route `/lab/auto-import/`.

## Impact

`src/pages/lab/*`, `src/layouts/SiteLayout.astro`,
`tests/e2e/group-popup.spec.ts`, `tests/e2e/auto-import.spec.ts`, `README.md`,
`PRODUCT.md`. No production route, dependency, or Telegram Mini App behavior
changes.
