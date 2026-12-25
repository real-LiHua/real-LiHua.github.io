# Proposal

## Why

Article pages currently have no discussion surface. Readers who arrive via the
static site or the Telegram Mini App cannot leave feedback on a post, and there
is no connection between GitHub-hosted discussion and Telegram-native identity.

## What Changes

- Add a comment section to every article page (`/posts/<slug>/`).
- Show GitHub Discussions comments through giscus (public, read via GitHub,
  write via giscus OAuth in a regular browser), configured for
  `real-LiHua/real-LiHua.github.io`.
- Show Telegram comments through tgcloud (read and write inside Telegram Mini
  App), stored in the project's tgcloud database.
- Add tgcloud endpoints for listing and adding Telegram comments.
- Inside the Telegram Mini App, merge giscus comments (fetched from the public
  `giscus.app/api/discussions` API, no token) and Telegram comments into one
  chronological comment flow, each with its source label. Only the Telegram
  comment input box is shown (no GitHub/giscus input box). In a regular browser,
  only giscus is shown (with its input box).

## Non-Goals

- No GitHub <-> tgcloud data synchronization.
- No shared identity between GitHub and Telegram users.
- No GitHub OAuth/write path implemented by this project.
- No anonymous browser write path for Telegram comments.
- No moderation/admin UI.
- No comment support outside article pages.

## Product / Spec Impact

`PRODUCT.md` currently states "Out of scope: ... comments ..." and comment-like
paths are absent from behavior specs. This change requires an explicit product
decision to allow comments and a spec delta before implementation.

## Capabilities

### New Capabilities

- `article-comments`: article pages show GitHub (giscus) and Telegram (tgcloud)
  comments, and Telegram users with verified `initData` can post Telegram
  comments.

### Modified Capabilities

- `telegram-mini-app`: no behavior change required; comment posting reuses the
  existing Mini App `initData`/Serverless call context.

## Impact

- `src/pages/posts/[slug].astro`: mount comment section.
- `src/components/GiscusComments.tsx` (existing): giscus React island; **not
  mounted inside the Telegram Mini App** (no GitHub comment input box there).
- `src/components/TelegramComments.astro` (existing): tgcloud comment UI;
  inside the Mini App it fetches giscus comments from the public
  `giscus.app/api/discussions` API, merges them with `Serverless.call(
  'commentsList')` results into one chronological flow, and renders only the
  Telegram comment input box.
- `src/lib/comments-config.ts` (existing): public giscus config constants.
- `src/lib/telegram-comments.ts` (existing): pure normalize/validation
  helpers for tests.
- `tgcloud/schema.js` (existing): `comments` table export.
- `tgcloud/endpoints/commentsList.js`, `tgcloud/endpoints/commentsAdd.js`
  (existing): list/add.
- Tests: unit tests for pure helpers; Playwright/e2e for article comment UI;
  tgcloud endpoint checks via `tgcloud run`/node tests as applicable.
- Docs: `README.md` / `PRODUCT.md` only if product decision is accepted.
