# 李华的博客 🖋️ — A quiet reader for long-form posts

[![Deploy](https://img.shields.io/github/actions/workflow/status/real-LiHua/real-LiHua.github.io/deploy.yml?branch=main&style=flat-square&label=deploy)](https://github.com/real-LiHua/real-LiHua.github.io/actions/workflows/deploy.yml)
[![Site](https://img.shields.io/website?url=https%3A%2F%2Freal-lihua.github.io&style=flat-square&label=site)](https://real-lihua.github.io)
[![Mirror](https://img.shields.io/website?url=https%3A%2F%2Flihua.codeberg.page&style=flat-square&label=mirror)](https://lihua.codeberg.page)
[![RSS](https://img.shields.io/badge/RSS-feed-orange?style=flat-square&logo=rss&logoColor=white)](https://real-lihua.github.io/rss.xml)
[![Astro](https://img.shields.io/github/package-json/dependency-version/real-LiHua/real-LiHua.github.io/astro?style=flat-square&logo=astro&logoColor=white&label=Astro)](https://astro.build/)
[![Tailwind CSS](https://img.shields.io/github/package-json/dependency-version/real-LiHua/real-LiHua.github.io/tailwindcss?style=flat-square&logo=tailwindcss&logoColor=white&label=Tailwind%20CSS)](https://tailwindcss.com/)
[![TypeScript](https://img.shields.io/github/package-json/dependency-version/real-LiHua/real-LiHua.github.io/typescript?style=flat-square&logo=typescript&logoColor=white&label=TypeScript)](https://www.typescriptlang.org/)
[![pnpm](https://img.shields.io/github/package-json/packageManager/real-LiHua/real-LiHua.github.io?style=flat-square&logo=pnpm&logoColor=white&label=pnpm)](https://pnpm.io/)
[![MDX](https://img.shields.io/badge/MDX-1B1F24?style=flat-square&logo=mdx&logoColor=white)](https://mdxjs.com/)
[![Playwright](https://img.shields.io/badge/Playwright-2EAD33?style=flat-square&logo=playwright&logoColor=white)](https://playwright.dev/)
[![Agent Friendly](https://agentfriendlycode.com/api/badge/github/real-LiHua/real-LiHua.github.io.svg)](https://agentfriendlycode.com/score/github/real-LiHua/real-LiHua.github.io)
[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/real-LiHua/real-LiHua.github.io)
[![License](https://img.shields.io/badge/license-VibeCoded_AI--Slop_v1.0-blue?style=flat-square)](LICENSE)

A personal Astro site for reading long-form posts in Simplified Chinese. The live site is at [real-lihua.github.io](https://real-lihua.github.io); a mirror is deployed to [lihua.codeberg.page](https://lihua.codeberg.page).

The repository currently ships a reader preview. Fixture posts under `tests/fixtures/posts/` are labeled as preview content and are excluded from CI builds; `src/content/posts/` is the production content source (mounted as a git submodule).

## Quick start

```sh
pnpm install
pnpm run dev
```

Open `http://localhost:4321`. The dev script builds first, then starts Astro.

## Content and routes

Posts live in `src/content/posts/` as `.md` or `.mdx`. Frontmatter is validated by `src/content.config.ts` (`title`, `description`, `publishedAt`, `readingTime`, `isPreview`, optional `topics`, optional ordered `series`). Entries with `isPreview: true` stay labeled in the UI and out of `/rss.xml`.

| Route                               | Purpose                                                           |
| ----------------------------------- | ----------------------------------------------------------------- |
| `/`                                 | Home feed                                                         |
| `/posts/`                           | Article archive                                                   |
| `/posts/<slug>/`                    | Article page with outline, anchors, neighbors, and series context |
| `/posts/years/<year>/`              | Year archive                                                      |
| `/topics/<slug>/`                   | Topic archive                                                     |
| `/series/`, `/series/<id>/`         | Series index and ordered series                                   |
| `/search/`                          | Direct search page; the shared dialog is the primary entry point  |
| `/rss.xml`                          | RSS feed for non-preview entries                                  |
| `/sitemap-index.xml`, `/robots.txt` | Crawler entry points                                              |
| `/.well-known/ard.json`             | ARD catalog                                                       |
| `/open-graph/**`                    | Prerendered share cards                                           |

Search uses a build-time Orama index at `/search-index.json` with a Mandarin tokenizer. WebMCP exposes read-only post tools only in browsers that support it.

## Fonts and share cards

Local development uses the installed Maple Mono Normal NF CN system font. GitHub Actions resolves the latest stable Maple Font release, verifies it, caches it by release tag, and prepares it for build-time WOFF2 subsetting. `pnpm run check:font-output` rejects generated CSS that points at remote or missing font files.

Open Graph cards are prerendered at build time under `/open-graph/**` with `astro-og-canvas`, using the paper/ink palette from [DESIGN.md](DESIGN.md). Set `MAPLE_FONT_PATH` to a local TTF/OTF file to override the font source.

## Telegram Mini App

The site can run as a read-only Telegram Mini App. Set the Mini App URL to `https://real-lihua.github.io` in [@BotFather](https://t.me/BotFather). Inside Telegram, the client palette is applied before first paint, theme changes follow the client, and the WebApp SDK loads after `window.load`. Regular browsers are unaffected.

## Development

| Command               | Purpose                           |
| --------------------- | --------------------------------- |
| `pnpm run check`      | Run Astro/TypeScript checks       |
| `pnpm run build`      | Build the site and search index   |
| `pnpm test`           | Run Playwright tests              |
| `pnpm run test:unit`  | Run Node unit tests               |
| `pnpm run lint:md`    | Lint Markdown                     |
| `pnpm run lighthouse` | Audit built pages with Lighthouse |

Useful references: [CONTRIBUTING.md](CONTRIBUTING.md), [DESIGN.md](DESIGN.md), [PRODUCT.md](PRODUCT.md), and [openspec/](openspec/).

## License

[VibeCoded AI-Slop License v1.0](LICENSE)
