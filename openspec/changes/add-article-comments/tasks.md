# Tasks

Implement each behavior task using TDD: write or update its automated test
first, run it and confirm the expected failure, implement the smallest
passing change, then refactor with tests remaining green.

## 0. Product/spec gate

- [ ] 0.1 Confirm product decision to allow comments (PRODUCT.md currently lists
      comments as out of scope). Update PRODUCT.md/README.md only after this decision.

## 1. giscus (GitHub Discussions) block

- [ ] 1.1 Add a failing test asserting an article page renders a comment
      section with a labeled GitHub/giscus block. Then add `src/lib/comments-config.ts`
      (public config: `real-LiHua/real-LiHua.github.io`, `R_kgDOMAtlqQ`,
      Announcements `DIC_kwDOMAtlqc4DOJzR`, `pathname`, strict, zh-CN) and a
      `GiscusComments` React island (`@giscus/react`, `client:visible`) mounted on
      `src/pages/posts/[slug].astro`. Confirm the test passes.
- [ ] 1.2 Add/extend a failing test for theme mapping (site dark/light ->
      giscus theme). Implement the smallest theme-sync logic and confirm pass.

## 2. tgcloud comments data/endpoints

- [ ] 2.1 Add a failing test/check for comment normalization/validation helpers
      (valid slug `/posts/<slug>/`, non-empty trimmed body, max length, nickname
      fallback from Telegram user). Implement smallest helpers.
- [ ] 2.2 Add failing endpoint tests/checks for `commentsList`: valid slug returns
      chronological items; invalid slug returns stable input error; empty returns
      `{items:[]}`. Then add `comments` table export in `tgcloud/schema.js` and
      `tgcloud/endpoints/commentsList.js`.
- [ ] 2.3 Add failing endpoint tests/checks for `commentsAdd`: verified
      `ctx.initData.user` required (no group-membership requirement), invalid input
      rejected, valid input stores comment with verified user id/nickname. Then add
      `tgcloud/endpoints/commentsAdd.js`. No client-supplied identity trusted.
- [ ] 2.4 After deploy, apply schema with `npx tgcloud migrate` (push reports
      pending DB changes but does not apply them).

## 3. Telegram comments UI

- [ ] 3.1 Add a failing UI test for the Telegram comments block: renders label,
      loads list via Serverless.call when Telegram WebApp is available, shows empty
      state. Implement `TgComments` component and mount under the article comment
      section.
- [ ] 3.2 Add a failing UI test for write gating: outside Telegram/Mini App
      context the write action is unavailable and a truthful message is shown;
      with verified Mini App context submit calls `commentsAdd` and refreshes list.
      Implement smallest passing behavior.
- [ ] 3.3 Add a failing test for markup-safe rendering: comment body/nickname
      containing HTML renders as text. Confirm no innerHTML path.

## 4. Verification / docs

- [ ] 4.1 Run relevant tests, `pnpm run check`, and `pnpm run build` (or smallest
      relevant build path). Confirm no regression.
- [ ] 4.2 Record manual verification notes: giscus loads on article page; in
      Telegram Mini App commentsList/commentsAdd work; in browser Telegram block is
      read-only/unavailable message; giscus app/discussions enabled.
