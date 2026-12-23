# Proposal

## Why

Article pages currently have no discussion surface. Readers who arrive via the
static site or the Telegram Mini App cannot leave feedback on a post, and there
is no connection between GitHub-hosted discussion and Telegram-native identity.

## What Changes

- Add a comment section to every article page (`/posts/<slug>/`).
- Show GitHub Discussions comments through giscus (public, read and write via
  GitHub), configured for `real-LiHua/real-LiHua.github.io`.
- Show Telegram comments through tgcloud (read and write inside Telegram Mini
  App), stored in the project's tgcloud database.
- Add tgcloud endpoints for listing and adding Telegram comments.
- Keep the two sources visually separate but co-located in one comment section
  (2a: no merge/sync into one data stream).

## Non-Goals

- No GitHub <-> tgcloud synchronization.
- No unified merged comment list.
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
- `src/components/GiscusComments.tsx` (new): giscus React island.
- `src/components/TgComments.astro` or `.tsx` (new): tgcloud comment UI.
- `src/lib/comments-config.ts` (new): public giscus config constants.
- `src/lib/telegram-comments.ts` (new, optional): pure normalize/validation
  helpers for tests.
- `tgcloud/schema.js`: `comments` table export.
- `tgcloud/endpoints/commentsList.js`, `tgcloud/endpoints/commentsAdd.js`: list/add.
- Tests: unit tests for pure helpers; Playwright/e2e for article comment UI;
  tgcloud endpoint checks via `tgcloud run`/node tests as applicable.
- Docs: `README.md` / `PRODUCT.md` only if product decision is accepted.
