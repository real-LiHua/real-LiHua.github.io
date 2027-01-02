# 架构说明

本文档描述当前仓库的实际结构与运行方式，作为代码阅读入口；行为细节以 `openspec/` 与源码为准。

## 总览

这是一个以 Astro 为核心的个人博客阅读站，同时包含：

- 面向浏览器的静态/按需混合站点（文章阅读、归档、搜索、RSS、OG 图）。
- 面向 Telegram Mini App 的同源构建变体（`TELEGRAM_BUILD=true`）。
- 基于 `tgcloud` 的 Bot/服务端模块（评论、通知、AI/MCP、文件系统等能力），位于 `src/bot/`。
- 辅助工具：`scripts/`（字体、部署、检查）与 `src/rust/`（`blogctl` 内容管理 CLI）。

```mermaid
flowchart LR
  subgraph Repo[仓库]
    Content["src/content/posts<br/>内容子模块"]
    Site["Astro 站点<br/>src/pages + layouts + components + lib"]
    Bot["src/bot<br/>tgcloud handlers/endpoints/tasks"]
    Scripts["scripts/<br/>字体/检查/部署辅助"]
    Blogctl["src/rust + vpr blogctl<br/>内容管理 CLI"]
  end

  Reader[浏览器读者] -->|HTTP| Site
  Agent["兼容 WebMCP 的浏览器/Agent"] -->|只读工具| Site
  TG[Telegram 客户端] -->|Mini App WebView| Site
  Site -->|Serverless.call| Bot
  Bot -->|DB/KV/Telegram API| TGCloud[(tgcloud 平台)]
  Content --> Site
  Scripts --> Site
  Blogctl --> Content
```

## 代码结构

| 路径 | 职责 |
| --- | --- |
| `src/pages/` | Astro 路由：首页、文章、标签、系列、年份归档、搜索、RSS、robots、sitemap、OG 图、实验页。 |
| `src/layouts/SiteLayout.astro` | 全站壳层：头部导航、主题切换、搜索弹窗、Telegram bootstrap、全局样式入口。 |
| `src/components/` | UI 组件；`ui/` 为 shadcn/ui 组件，评论含 Giscus/Telegram 两套实现。 |
| `src/lib/` | 内容读取、日期/元数据、Markdown、搜索索引、OG、WebMCP 补丁、Telegram 辅助、字体/图标等纯逻辑。 |
| `src/content.config.ts` | 内容集合 schema（`posts`）；本地/测试可包含 `tests/fixtures/posts/`，CI 构建排除 fixture。 |
| `src/bot/` | tgcloud 模块：`handlers/` 消息入口，`endpoints/` 前端可调用接口，`tasks/` 定时任务，`schema.ts` 数据表。 |
| `scripts/` | Maple 字体准备/校验、Markdown 依赖检查、tgcloud push 重试包装、Lighthouse 等。 |
| `src/rust/main.rs` | `blogctl` CLI。 |
| `astro.config.ts` | Astro/Vite 集成装配、Markdown 处理、字体插件、WebMCP 注入与 manifest 收敛。 |
| `vite.config.ts` | Vite+ 格式/检查/lint/pack 配置；`src/bot` 打包相关 bundling 规则也在此维护。 |
| `tgcloud.jsonc` | tgcloud 静态托管与定时任务配置；静态源为 `dist/client`。 |

## 构建与运行模式

站点存在两种构建模式，运行时行为通过环境变量区分：

```mermaid
flowchart TD
  A["vpr build / vpr dev"] --> B{TELEGRAM_BUILD=true?}
  B -- 否 --> C[常规 Web 构建]
  B -- 是 --> D[Telegram Mini App 构建]

  C --> C1["启用 astro-webmcp<br/>仅 posts 集合"]
  C --> C2[启用 sitemap]
  C --> C3[不注入 Telegram SDK 集成]
  C --> C4["RSS/robots 正常输出"]

  D --> D1[不启用 astro-webmcp]
  D --> D2[不启用 sitemap]
  D --> D3["注入 telegramSdkIntegration<br/>校验 public/telegram-web-app.js"]
  D --> D4["RSS 返回 404<br/>robots Disallow"]
```

关键约束：

- `astro.config.ts` 中 `output: "server"`，适配器为 `@astrojs/node` standalone；多数页面通过 `export const prerender = true` 预渲染。
- Markdown 通过 `satteri` 处理（`src/lib/markdown.ts`），并启用 Mermaid 渲染；项目禁止 unified/remark/rehype 依赖（`vpr test:markdown-dependencies` 检查）。
- 字体构建仅在 GitHub Actions 且设置 `MAPLE_FONT_RELEASE_TAG` 时启用子集化流程；本地开发走系统字体，不强制下载字体资源。

## 内容与页面渲染

```mermaid
flowchart LR
  subgraph Sources[内容来源]
    Posts["src/content/posts/**/*.md(x)<br/>生产内容子模块"]
    Fixtures["tests/fixtures/posts/**/*.md(x)<br/>本地/测试 fixture"]
  end

  Schema["src/content.config.ts<br/>Zod schema + slug/id 规则"]
  Loader[Astro Content Collection]
  Lib["src/lib/*<br/>日期/校验/元数据/RSS/搜索文本"]
  Pages["src/pages/*"]
  Layout[SiteLayout + components]

  Posts --> Loader
  Fixtures -. CI 外 .-> Loader
  Schema --> Loader
  Loader --> Lib --> Pages --> Layout
  Pages --> HTML["预渲染/按需 HTML"]
```

内容模型（来自 `src/content.config.ts`）：

- 必填：`title`、`description`、`publishedAt`、`readingTime`。
- 可选：`tags[]`（`name` + `slug`）、`series`（`id`、`order`、`title`）。
- 路由 slug 由内容条目路径生成；`posts` 与 fixture 目录前缀会被剥离，保持 `/posts/<id>/` 稳定。

主要页面职责：

- `/`：首页文章列表。
- `/posts/[slug]/`：文章页，包含元信息、标签、系列上下文、邻接导航、评论区。
- `/posts/years/[year]/`、`/tags/*`、`/series/*`：归档浏览。
- `/search/`：页面内搜索入口；站点导航同时提供 dialog 搜索。
- `/lab/*`：测试/实验页面（含评论与 Telegram 相关验证页）。

## 搜索、OG 与 WebMCP

```mermaid
flowchart TD
  Posts[(posts collection)] --> SI["search-index.json.ts<br/>buildSearchIndex"]
  SI --> Orama[(Orama 原始索引)]
  Dialog["SiteSearch / 搜索弹窗"] -->|浏览器加载| Orama
  Tokenizer["search-tokenizer<br/>中英文分词配置"] --> SI
  Tokenizer --> Client[orama-webmcp-client.ts]

  Posts --> OG["open-graph/[...route].ts<br/>astro-og-canvas"]
  OG --> PNG["/open-graph/**/*.png"]

  Posts --> WM[astro-webmcp 集成]
  WM --> Manifest["/_webmcp/manifest.json"]
  WM --> Patch["webmcp-client-patch.ts<br/>go_to 导航需确认"]
  Client --> WM
```

说明：

- 搜索索引在构建时由 `src/pages/search-index.json.ts` 生成，只包含内容集合中的公开文章。
- WebMCP 仅在非 Telegram 构建启用，集合限制为 `posts`；构建后会收敛 manifest，仅保留公开文章条目并过滤搜索弹窗标题。
- `go_to` 注入脚本被补丁为 fail-closed：浏览器未提供确认能力时拒绝导航。
- OG 图在构建时预渲染，使用 `src/lib/og-image.ts` 的固定品牌样式与 Maple 字体。

## Telegram Mini App 与评论

### 客户端

```mermaid
sequenceDiagram
  participant U as 用户
  participant P as SiteLayout/页面
  participant B as TelegramBootstrap
  participant SDK as telegram-web-app.js
  participant C as TelegramComments(App)
  participant API as tgcloud endpoints

  U->>P: 打开页面
  alt TELEGRAM_BUILD=true
    P->>B: 首屏前内联脚本
    B->>B: 读取 tgWebApp* 启动参数<br/>必要时从 sessionStorage 恢复
    B->>P: 应用 telegram/dark 类与主题变量
    P->>SDK: window.load 后加载本地 SDK
  else 普通浏览器
    P->>P: 按 localStorage/系统偏好设置主题
  end

  U->>C: 查看/发表评论
  C->>API: commentsList / commentsAdd / commentsEdit / commentsDelete / commentsUpvote
  API-->>C: JSON 结果
```

### Bot/服务端模块

```mermaid
flowchart LR
  Msg[Telegram 消息] --> Handler["src/bot/handlers/message.ts"]
  Handler -->|命令/回复通知/AI 对话| Logic["src/bot/lib/*"]
  Handler --> DB[(D1/SQLite via sdk/db)]
  Web[站点评论组件] --> EP["src/bot/endpoints/*"]
  EP --> DB
  EP --> Notify["通知/设置/映射"]
  Cron[tgcloud schedule] --> Task["src/bot/tasks/fsGc.ts"]
  Task --> DB
  Task --> KV[(kv)]
  Schema["src/bot/schema.ts"] --> DB
```

边界说明：

- 评论相关组件同时存在 Giscus 与 Telegram 实现。`CommentsSection.astro` 当前渲染 Giscus 评论块；Telegram 评论组件（`TelegramComments*.astro/tsx`）通过 tgcloud endpoint 读写评论数据。
- `src/bot/schema.ts` 定义评论、回复通知、AI 会话/配额、MCP 配置、虚拟文件系统等表；这是 tgcloud 侧数据模型，不等同于站点静态内容模型。
- Bot 代码运行在 tgcloud 平台能力之上（`sdk`、`sdk/db`、`kv`、Telegram Bot API），与 Astro 前端分开构建/部署。

## 部署与检查

```mermaid
flowchart TD
  Push["push 到 main / workflow_dispatch"] --> GH[GitHub Actions: deploy.yml]

  GH --> J1[github job]
  J1 --> J1a[checkout + submodules]
  J1a --> J1b["安装依赖 / 解析 Maple Font release"]
  J1b --> J1c[prepare:font + vp run build]
  J1c --> J1d[check:font-output]
  J1d --> J1e["上传 dist/client 到 GitHub Pages"]

  GH --> J2[tgcloud job]
  J2 --> J2a[checkout + submodules + 字体准备]
  J2a --> J2b["TELEGRAM_BUILD=true<br/>SITE_URL=tgcloud 域名"]
  J2b --> J2c[vp run build + check:font-output]
  J2c --> J2d["node scripts/tgcloud-push.mjs<br/>对瞬时错误重试"]

  GH --> J3[codeberg job]
  J3 --> J3a["独立构建<br/>SITE_URL=https://lihua.codeberg.page"]
  J3a --> J3b[git push --mirror 到 Codeberg]
```

本地/CI 常用检查（按改动范围选最小集合）：

- `vp check`：格式、lint、类型检查。
- `vpr check`：Astro/TypeScript 检查。
- `vpr build`：站点构建。
- `vpr test` / `vpr test:unit`：Playwright 与 Node 单测。
- `vpr test:markdown-dependencies`：阻止引入 unified/remark/rehype。
- `vpr test:font-output`：校验字体产物不是远程/缺失引用。

## 扩展注意点

- 新增页面或内容能力时，优先复用 `src/lib/` 的内容读取与校验逻辑，避免页面各自实现一套过滤规则。
- 涉及公开内容的机器可读输出（搜索索引、RSS、sitemap、WebMCP manifest）必须只反映公开文章。
- Telegram 构建与普通构建共享大部分页面，但导航、可发现性文件和 WebMCP 行为不同；改动时需同时考虑两种模式。
- `src/bot/` 属于 tgcloud 运行时，不要把 Node/浏览器侧假设直接带入；修改前先确认 `tgcloud.jsonc`、`src/bot/package.json` 与对应 endpoint/handler 契约。
