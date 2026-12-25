# Dependency candidates

Projects from the Astro, satteri, and syntax-tree ecosystems, filtered to what
this repository could adopt. A shortlist with decisions, not a wish list:
nothing here is installed unless its row says so.

Scan performed **2026-11-14**. Stars, last-push dates, and npm peer ranges are
point-in-time; re-check before acting on an old entry.

## How the list was produced

1. `gh api orgs/withastro/members` → 36 logins.
2. `gh api users/<login>/repos` per member, dropping forks and archived repos →
   1,585 repositories.
3. Keyword filter on name, description, and topics (`astro`, `satteri`,
   `starlight`) → 386 repositories.
4. `npm view <package> peerDependencies` against this repo's `astro` range at scan time (`^7.4.11`; `^7.4.13` today).

To refresh:

```sh
# withastro members → personal repos
gh api orgs/withastro/members --jq '.[].login' > /tmp/members.txt
cat /tmp/members.txt | xargs -P 4 -I{} gh api \
  "users/{}/repos?per_page=100&sort=updated" --paginate \
  --jq '.[] | select(.fork == false and .archived == false)'

# syntax-tree org repos
gh api "orgs/syntax-tree/repos?per_page=100" --paginate \
  --jq '.[] | select(.fork == false and .archived == false)'
```

## Rust CLI dependencies

| Package         | Version  | Use                                                                                                                                                                                                                            |
| --------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pinyin`        | `0.11.0` | Transliterate Chinese post titles/slugs to ASCII pinyin for `blogctl new` / slug lookup. Chosen over `pinyin_zh` (less maintained) and hand-rolled mapping; `plain()` gives toneless output matching requested `ni-hao` style. |
| `clap_complete` | `4.6.12` | Generate bash/fish/zsh completion scripts from the existing clap definition for `blogctl completion <shell>`; no hand-maintained command list.                                                                                 |

## Build script dependencies

| Package               | Version  | Use                                                                                                                         |
| --------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `@actions/tool-cache` | `^4.0.0` | Download/extract helpers available for GitHub Actions scripts; used by `scripts/prepare-maple-font.mjs` for zip extraction. |
| `@actions/io`         | `^3.0.2` | Filesystem helpers (`mkdirP`/`rmRF`/`cp`/`mv`) used by `scripts/prepare-maple-font.mjs`.                                    |

## satteri is not a member project

`satteri` lives under the `bruits` organization (1,307★), whose members are
`delucis`, `goulvenclech`, and `Princesseuh`. `ematipico/satteri`,
`HiDeoo/satteri`, and `morinokami/satteri` are forks only.

So there is no member-published satteri plugin to adopt. The site keeps the
community package `@xingwangzhe/satteri-mermaid`, and remark/rehype plugins are
out of scope: `src/lib/markdown.ts` runs a satteri processor, not a unified
pipeline.

## syntax-tree utilities

Scan performed **2026-11-14**: 140 repositories under `syntax-tree` (8 members).
The org is the AST layer satteri replaces, so only plain tree utilities qualify.
`satteri` returns standard MDAST/HAST from `markdownToMdast` / `markdownToHast`
and hands plugins plain node objects, so utilities that do not depend on
`unified` work; parsers, remark extensions, and `mdast-util-to-hast` are
redundant.

### Adopted

| Package                | Version  | Use                                   |
| ---------------------- | -------- | ------------------------------------- |
| `mdast-util-to-string` | `^4.0.0` | Plain text for the Orama search index |

`src/lib/search.ts` parses each post body with `markdownToMdast` and extracts
text with `toString(tree, { includeHtml: false })`. The previous regex pass
stripped `_` and `*` inside inline code (`snake_case` → `snakecase`).

### Removed as unused

`mdast-util-toc`, `hast-util-from-html`, `hast-util-to-html`, and
`hast-util-to-text` were declared but never imported. The outline is built
client-side from the rendered DOM, satteri serializes HTML itself, and reading
time is a hand-written frontmatter field.

### Worth adding later

| Package                                   | ★ · pushed                 | Prerequisite                                  |
| ----------------------------------------- | -------------------------- | --------------------------------------------- |
| `hast-util-sanitize`                      | 60 · 2024-10               | Rendering HTML from an untrusted source       |
| `hast-util-select`, `unist-util-select`   | 43 · 2025-02, 71 · 2026-06 | Needing `querySelector` over a tree           |
| `unist-util-visit`                        | 359 · 2026-10              | Build scripts walking a whole tree            |
| `hast-util-reading-time`                  | 57 · 2023-08               | Automating `readingTime` (unreliable for CJK) |
| `hast-util-truncate`, `hast-util-excerpt` | 4 · 2023-08, 2 · 2023-08   | Auto-generated summaries                      |
| `unist-util-inspect`                      | 32 · 2024-12               | Debugging trees                               |

### Rejected

- `mdast-util-from-markdown`, `mdast-util-gfm*`, `mdast-util-math`,
  `mdast-util-directive`, `mdast-util-frontmatter`, `mdast-util-mdx*`:
  satteri's built-in `features` already parse these.
- `mdast-util-to-hast`, `mdast-util-to-markdown`: conversion and serialization
  happen inside satteri, and the site never writes Markdown back.
- `hast-util-to-estree`, `hast-util-to-jsx-runtime`, `estree-util-*`: Astro and
  MDX own the JSX stage.
- `xast-util-sitemap`, `xast-util-feed`: `@astrojs/sitemap` and `@astrojs/rss`
  already cover them.
- `nlcst-*`: no natural-language/prose-checking pipeline.
- `hast-util-from-dom`, `hast-util-to-dom`, `*-parse5`: no DOM or parse5
  boundary.
- `hastscript`, `unist-builder`: satteri custom nodes accept plain objects.
- Predicate helpers (`hast-util-is-element`, `hast-util-has-property`,
  `hast-util-whitespace`, …): a field check is shorter than a dependency.

## Already adopted

| Package             | Version   | Source                           |
| ------------------- | --------- | -------------------------------- |
| `astro-og-canvas`   | `^0.13.3` | `delucis/astro-og-canvas` (289★) |
| `astro-auto-import` | `^0.6.0`  | `delucis/astro-auto-import`      |

## Recommended

| Package     | ★   | Last push  | Astro 7 peer | Why                           |
| ----------- | --- | ---------- | ------------ | ----------------------------- |
| `astro-og`  | 35  | 2026-03-09 | `>=5.0.0`    | Dev-toolbar OpenGraph preview |
| `astro-mcp` | 61  | 2026-05-01 | `>=5.0.0`    | MCP server for Astro projects |

Both are development-only. `astro-og` costs nothing in the build; `astro-mcp`
is optional tooling for agent workflows.

## Conditional

Adopt only when the prerequisite becomes true.

| Package                   | ★ · pushed      | Astro 7 peer | Prerequisite                    |
| ------------------------- | --------------- | ------------ | ------------------------------- |
| `astro-embed`             | 405 · 2026-11   | `^7.0.0`     | Posts embed media               |
| `astro-emit-asset`        | 10 · 2026-11    | `^7.0.0`     | An endpoint emits a static file |
| `@inox-tools/sitemap-ext` | 145\* · 2026-10 | `^7`         | Per-route sitemap metadata      |
| `astro-loading-indicator` | 112 · 2026-07   | `^4`–`^7`    | `ClientRouter` is adopted       |
| `astro-vtbot`             | 365 · 2026-09   | 7            | `ClientRouter` is adopted       |
| `astro-content-devtools`  | 21 · 2024-01    | `>=4.0.0`    | Adding Solid is acceptable      |
| `astro-remote`            | 203 · 2025-03   | none         | Remote content to render        |

- `astro-embed`: low-JavaScript YouTube, Vimeo, Bluesky, Mastodon, Twitter, and
  link-preview components. No post contains an embed today.
- `astro-emit-asset`: prerendered endpoints already cover current needs.
- `*` inox-tools is a monorepo. `sitemap-ext` 0.11.0, `cut-short` 3.0.0,
  `content-utils` 0.16.0, `astro-when` 3.0.0 all target `^7`;
  `@inox-tools/git-redirect` returns 404 on the npm registry.
- `astro-content-devtools` requires `@astrojs/solid-js` and `solid-js`.
- `astro-remote`: last push 2025-03.

## Live2D (not adopted)

Scan performed **2026-12-17** (`pnpm search`/`pnpm view`, `gh search`/`gh repo view`, README/source inspection). No Live2D dependency is installed. Adding one is a product/design tradeoff: a character is decorative (PRODUCT restraint/feature-creep; DESIGN quiet) and would need OpenSpec + TDD, explicit opt-in, `prefers-reduced-motion` handling, no layout obstruction, and separate model/Cubism EULA license confirmation.

| Package                                  | ★ · pushed     | License · size    | WebMCP fine-grained control | Notes                                                                                                                                                                                                                              |
| ---------------------------------------- | -------------- | ----------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `l2d` (`hacxy/l2d`, 2.1.1)               | 61 · 2026-05   | MIT · ~1.5 MB     | **Best fit**                | Framework-free canvas API: `load/destroy`, `playMotion`/`getMotions`, `setExpression`/`getExpressions`, `setParams`/`getParams` (per-param), `setPosition/Scale/Volume`, `getHitAreaBounds`, events. Maps cleanly to WebMCP tools. |
| `l2d-widget` (`hacxy/l2d-widget`, 0.1.2) | 657 · 2026-08  | MIT · ~1.5 MB     | Good (via `widget.l2d`)     | Drop-in widget (`switchModel/sleep/destroy`) with built-in menu/tips; fine control needs the underlying `l2d` instance.                                                                                                            |
| `easy-live2d` (1.1.0)                    | 224 · 2026-12  | MIT · ~3.9 MB     | Good, higher cost           | Pixi.js v8/WebGL2 + separate Cubism Core script; motion/expression/param/voice/hit APIs.                                                                                                                                           |
| `untitled-pixi-live2d-engine` (1.5.3)    | 85 · 2026-12   | MIT · ~3.6 MB     | Engine-level                | Low-level Pixi v8 engine; build your own UI/pipeline.                                                                                                                                                                              |
| `pixi-live2d-display` (0.4.0)            | 1521 · 2024-08 | MIT · ~1.5 MB     | Stale stack                 | Peer-locked to `@pixi/*@^6`; maintenance slowed.                                                                                                                                                                                   |
| `live2d-widget` (xiazeyu, 3.1.4)         | — · 2019       | GPL-2.0 · ~3.6 MB | Reject                      | GPL-2.0, stale, `opencollective(-postinstall)` deps.                                                                                                                                                                               |

If adopted for agent control, prefer `l2d` directly and expose only explicit, role-scoped WebMCP tools (no content mutation); current WebMCP surface is read-only post tools.

## Not a fit

- `astro-icon` (1,449★): duplicates `Icon.astro`, which draws icons from the
  Maple Mono glyph subset.
- `astro-ai-robots-txt` (20★): `src/pages/robots.txt.ts` is 15 lines already.
- `astro-imagetools` (431★): last push 2024-09, Astro 2/3 era.
- `astro-spa` (398★) and `astro-capo` (83★): last push 2022 and 2023.
- `astro-typed-links` (57★): peer range stops at `^6`.
- `satori-astro` (35★): `astro-og-canvas` already covers OG cards.
- `astro-d2`, `remark-auto-diff`, `remark-code-title`,
  `astro-remark-description` (60/7/26/7★): remark plugins, and the satteri
  processor is not a unified pipeline.
- `starlight-llms-txt` (117★) and HiDeoo's 20+ Starlight plugins: not a
  Starlight site.
- `brutal` (475★), `spectre` (164★), and other themes or starters: templates,
  not libraries.
