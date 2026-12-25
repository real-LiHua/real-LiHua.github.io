# 李华的博客 🖋️ — A quiet reader for long-form posts

[![Deploy](https://img.shields.io/github/actions/workflow/status/real-LiHua/real-LiHua.github.io/deploy.yml?branch=main&style=flat-square&label=deploy)](https://github.com/real-LiHua/real-LiHua.github.io/actions/workflows/deploy.yml)
[![Site](https://img.shields.io/website?url=https%3A%2F%2Freal-lihua.github.io&style=flat-square&label=site)](https://real-lihua.github.io)
[![Mirror](https://img.shields.io/website?url=https%3A%2F%2Flihua.codeberg.page&style=flat-square&label=mirror)](https://lihua.codeberg.page)
[![RSS](https://img.shields.io/badge/RSS-feed-orange?style=flat-square&logo=rss&logoColor=white)](https://real-lihua.github.io/rss.xml)
[![Astro](https://img.shields.io/github/package-json/dependency-version/real-LiHua/real-LiHua.github.io/astro?style=flat-square&logo=astro&logoColor=white&label=Astro)](https://astro.build/)
[![Tailwind CSS](https://img.shields.io/github/package-json/dependency-version/real-LiHua/real-LiHua.github.io/tailwindcss?style=flat-square&logo=tailwindcss&logoColor=white&label=Tailwind%20CSS)](https://tailwindcss.com/)
[![TypeScript](https://img.shields.io/github/package-json/dependency-version/real-LiHua/real-LiHua.github.io/typescript?style=flat-square&logo=typescript&logoColor=white&label=TypeScript)](https://www.typescriptlang.org/)
[![Vite+](https://img.shields.io/badge/Vite%2B-toolchain-646CFF?style=flat-square&logo=vite&logoColor=white)](https://viteplus.dev/)
[![MDX](https://img.shields.io/github/package-json/dependency-version/real-LiHua/real-LiHua.github.io/@astrojs/mdx?style=flat-square&logo=mdx&logoColor=white&label=MDX)](https://mdxjs.com/)
[![Playwright](https://img.shields.io/badge/Playwright-2EAD33?style=flat-square&logo=playwright&logoColor=white)](https://playwright.dev/)
[![License](https://img.shields.io/badge/license-VibeCoded_AI--Slop_v1.0-blue?style=flat-square)](LICENSE)
[![Agent Friendly](https://agentfriendlycode.com/api/badge/github/real-LiHua/real-LiHua.github.io.svg)](https://agentfriendlycode.com/score/github/real-LiHua/real-LiHua.github.io)
[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/real-LiHua/real-LiHua.github.io)

A personal Astro site for reading long-form posts in Simplified Chinese. It exposes one machine-readable article structure to people and agents, with ordered headings, stable anchors, and read-only WebMCP tools.

## Use the site

- Read posts at [real-lihua.github.io](https://real-lihua.github.io). The [Codeberg mirror](https://lihua.codeberg.page) serves the same site.
- Subscribe with [RSS](https://real-lihua.github.io/rss.xml). Search from `/search/` or the shared search dialog.

## Local development

```sh
vp install
vpr dev
```

Open `http://localhost:4321`. The dev task builds first, then starts Astro.

Local and test builds also load fixture posts from `tests/fixtures/posts/`; production builds (`CI`) exclude them. `src/content/posts/` is the production content source (mounted as a git submodule).

## Content and routes

Posts live in `src/content/posts/` as `.md` or `.mdx`. Frontmatter is validated by `src/content.config.ts` (`title`, `description`, `publishedAt`, `readingTime`, optional `tags`, optional ordered `series`).

| Route                               | Purpose                                                           |
| ----------------------------------- | ----------------------------------------------------------------- |
| `/`                                 | Home feed                                                         |
| `/posts/`                           | Article archive                                                   |
| `/posts/<slug>/`                    | Article page with outline, anchors, neighbors, and series context |
| `/posts/years/<year>/`              | Year archive                                                      |
| `/tags/`                            | Tag index                                                         |
| `/tags/<slug>/`                     | Tag archive                                                       |
| `/series/`, `/series/<id>/`         | Series index and ordered series                                   |
| `/search/`                          | Direct search page; the shared dialog is the primary entry point  |
| `/rss.xml`                          | RSS feed for published posts                                      |
| `/sitemap-index.xml`, `/robots.txt` | Crawler entry points                                              |
| `/.well-known/ard.json`             | ARD catalog                                                       |
| `/open-graph/**`                    | Prerendered share cards                                           |

`/lab/group-popup/` and `/lab/auto-import/` are test-only pages.

Search uses a build-time Orama index at `/search-index.json` with a Mandarin tokenizer. WebMCP exposes read-only post tools only in browsers that support it.

## Post management CLI

`vpr blogctl` manages posts under `src/content/posts/` (`new`, `list`, `edit`, `show`, `check`, `tags`, `series`). It can print shell completion scripts in two forms.

### Complete on `blogctl`

Completions register the command name `blogctl`, so add an alias and load the script:

```sh
alias blogctl='vpr blogctl --'
```

| Shell | Load completion                            |
| ----- | ------------------------------------------ |
| bash  | `eval "$(vpr blogctl -- completion bash)"` |
| fish  | `vpr blogctl -- completion fish \| source` |
| zsh   | `eval "$(vpr blogctl -- completion zsh)"`  |

### Complete directly on `pnpm`

Pass `--pnpm` to register the script on `pnpm` and `pn`, so `pnpm blogctl <Tab>` completes arguments. Load pnpm's completion first; the fish script does this itself.

bash (`~/.bashrc`):

```sh
eval "$(pnpm completion bash)"
eval "$(pnpm blogctl completion bash --pnpm)"
```

fish (`~/.config/fish/config.fish`):

```fish
pnpm blogctl completion fish --pnpm | source
```

zsh (`~/.zshrc`):

```sh
eval "$(pnpm completion zsh)"
eval "$(pnpm blogctl completion zsh --pnpm)"
```

This wraps pnpm's generated completion script, so re-check it after pnpm upgrades.

## Fonts and share cards

Local development uses the installed Maple Mono Normal NF CN system font. GitHub Actions resolves the latest stable Maple Font release, verifies it, caches it by release tag, and prepares it for build-time WOFF2 subsetting. `vpr check:font-output` rejects generated CSS that points at remote or missing font files.

Open Graph cards are prerendered at build time under `/open-graph/**` with `astro-og-canvas`, using the paper/ink palette from [DESIGN.md](DESIGN.md). Set `MAPLE_FONT_PATH` to a local TTF/OTF file to override the font source.

## Telegram Mini App

The site can run as a read-only Telegram Mini App. Set the Mini App URL to `https://real-lihua.github.io` in [@BotFather](https://t.me/BotFather). Inside Telegram, the client palette is applied before first paint, theme changes follow the client, and the WebApp SDK loads after `window.load`. Regular browsers are unaffected.

The `tgcloud/` directory contains the Telegram Mini App bot project (`tgcloud.jsonc` serves `dist/client` as static files). CI deploys it after the site build; manual deploy uses `vpx tgcloud push --force` (requires `TGCLOUD_TOKEN`).

## Deploy

Pushes to `main` run [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). The workflow builds the site, deploys the `tgcloud/` Mini App project (`vpx tgcloud push --force`, configured by `tgcloud.jsonc`, requires the `TGCLOUD_TOKEN` secret), publishes to GitHub Pages, and mirrors to Codeberg. The build reads `SITE_URL` for the canonical URL. It defaults to `https://real-lihua.github.io`; the mirror sets it to `https://lihua.codeberg.page`.

## Development

| Command                          | Purpose                                   |
| -------------------------------- | ----------------------------------------- |
| `vp check`                       | Format, lint, type check                  |
| `vpr check`                      | Run Astro/TypeScript checks               |
| `vpr build`                      | Build the site and search index           |
| `vpr test`                       | Run Playwright tests                      |
| `vpr test:unit`                  | Run Node unit tests                       |
| `vpr lint:md`                    | Lint Markdown                             |
| `vpr test:markdown-dependencies` | Reject unified/remark/rehype for Markdown |
| `vpr test:font-output`           | Check generated font CSS                  |
| `vpr lighthouse`                 | Audit built pages with Lighthouse         |

Useful references: [CONTRIBUTING.md](CONTRIBUTING.md), [DESIGN.md](DESIGN.md), [PRODUCT.md](PRODUCT.md), and [openspec/](openspec/).

## License

[VibeCoded AI-Slop License v1.0](LICENSE)
