# Design

## Decisions

### D1. Two sources, one comment section (2a)

The comment section is a single container (`data-comments-section`) holding two
independently sourced comment streams:

- **GitHub 讨论（giscus）**: official giscus client (`@giscus/react`) backed by
  GitHub Discussions. Visible **only in a regular browser**; inside the Telegram
  Mini App the giscus React island is not mounted (so no GitHub comment input
  box appears there).
- **Telegram 评论（tgcloud）**: project-owned list/write flow backed by tgcloud
  DB/endpoints. Visible **only inside the Telegram Mini App**; outside it the
  block is not rendered (no "unavailable" message, no empty placeholder).

Inside the Telegram Mini App the comment section merges both streams into one
chronological flow: giscus comments are fetched from the public
`https://giscus.app/api/discussions` API (no token needed), Telegram comments
from `Serverless.call('commentsList')`. Each comment retains its source label
(GitHub / Telegram). No data merge, no sync, no shared identity — the streams
are merged at render time only.

### D2. giscus configuration is public and fixed

Use public repo/category IDs (no secret):

- repo: `real-LiHua/real-LiHua.github.io`
- repoId: `R_kgDOMAtlqQ`
- category: `Announcements`
- categoryId: `DIC_kwDOMAtlqc4DOJzR`
- mapping: `pathname`
- strict: `1`
- reactionsEnabled: `1`
- emitMetadata: `0`
- inputPosition: `top`
- lang: `zh-CN`

The giscus mapping key is the article pathname (`/posts/<slug>/`), matching the
page route.

### D3. Telegram comments are stored per article slug

tgcloud table `comments` (named export in `tgcloud/schema.js`):

- `id` integer primary key autoincrement
- `slug` text not null (article pathname, e.g. `/posts/hello/`)
- `tg_user_id` integer not null (from verified `ctx.initData.user.id`)
- `nickname` text not null (derived from verified Telegram user)
- `body` text not null
- `created_at` integer timestamp default `unixepoch()`

Index: `(slug, created_at)` for list queries. No foreign keys.

### D4. Telegram write identity is verified initData (relaxed)

`commentsAdd` accepts writes only when `ctx.initData.user` is present and has a
numeric `id`. It does **not** require membership in group `-1002025381790`
(user-confirmed decision). Nickname and user id come only from verified
`initData`; body/slug come from input after validation.

### D5. Endpoint contract

- `POST /api/commentsList` (`tgcloud/endpoints/commentsList.js`)
  - input: `{ slug: string }`
  - output: `{ items: Array<{ id, slug, nickname, body, createdAt }> }`
  - reads by slug, ascending by createdAt/id.

- `POST /api/commentsAdd` (`tgcloud/endpoints/commentsAdd.js`)
  - input: `{ slug: string, body: string }`
  - requires verified `ctx.initData.user`
  - validates: slug is a post pathname (`/posts/.../` shape), body trimmed,
    non-empty, max length (e.g. 1000 chars)
  - output: created item / ok result.

Errors use `EndpointError` with stable codes (`NO_USER`, `BAD_INPUT`, etc.).

### D6. Environment boundary is honest

tgcloud endpoints are same-origin Mini App endpoints (`POST /api/<name>`). The
static site on GitHub Pages/Codeberg has no such API.

- GitHub giscus block: works wherever giscus/GitHub can load.
- Telegram block:
  - inside Telegram Mini App: can list and add (Serverless.call).
  - outside Mini App / no WebApp: the whole Telegram block is **not rendered** —
    no fallback message, no placeholder. The comment section shows giscus only.

This avoids fake empty/success states and keeps the Telegram surface strictly
Mini App–only.

### D7. Rendering and safety

- Telegram comment bodies render as plain text (`textContent` / normal text node),
  never `innerHTML`.
- Nickname/body are length-limited.
- giscus is loaded as a client island (`client:load`) so the comment input
  box renders reliably in regular browsers; the giscus iframe itself still
  lazy-loads via `loading="lazy"` to protect article first paint.

### D8. giscus public API (no token)

Inside the Telegram Mini App giscus comments are read from the public
`https://giscus.app/api/discussions` endpoint:

`GET /api/discussions?repo=<owner/repo>&term=<slug>&number=0&strict=true&first=15`

Returns `{ discussion.comments: [{ id, bodyHTML, createdAt, author: { login, avatarUrl }, reactions, replies }] }`.
No GitHub token or OAuth is required. The API is called from the browser
(fetch) inside the Mini App; the static site itself never calls it.

### D9. Rendering and safety

- Telegram comment bodies render as plain text (`textContent` / normal text
  node), never `innerHTML`.
- Giscus comments come as `bodyHTML`; before rendering they are converted to
  plain text (DOM parse → `textContent`) so no HTML/JS from GitHub Discussions
  is executed in the Mini App.
- Nickname/body are length-limited.
- giscus is loaded as a client island (`client:load`) so the comment input
  box renders reliably in regular browsers; the giscus iframe itself still
  lazy-loads via `loading="lazy"` to protect article first paint.

### D10. Theme

Giscus `theme` follows the site theme (`light`/`dark`) by observing the
existing `html.dark` class / theme state. Telegram block uses existing site
tokens.

## Risks

- Comments increase product scope and create user-generated content; moderation is
  manual (GitHub Discussions moderation + DB access for tgcloud) unless expanded.
- giscus requires the giscus app installed and Discussions enabled (already done).
- Telegram comment availability differs by environment (static host vs Mini App).
