import type { AstroIntegration } from "astro";
import tailwindcss from "@tailwindcss/vite";
import mdx from "@astrojs/mdx";
import node from "@astrojs/node";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import AutoImport from "astro-auto-import";
import { markdownProcessor } from "./src/lib/markdown";
import { patchWebMcpNavigation } from "./src/lib/webmcp-client-patch";
import { findPreparedMapleFont, mapleFontInputDirectory } from "./src/lib/maple-font";
import { telegramSdkIntegration } from "./src/lib/telegram-sdk";
import { defineConfig } from "astro/config";
import astroWebMCP from "astro-webmcp";
import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import type { fontPlugin } from "vite-plugin-font";
import githubDark from "@shikijs/themes/github-dark";

const isTelegramBuild = process.env.TELEGRAM_BUILD === "true";

// GitHub Dark keeps code surfaces matching the design system, but its comment
// color (#6a737d, 3.05:1 on #24292e) fails WCAG AA. Swap comments to GitHub's
// current github-dark comment color (#8b949e, 4.77:1).
const githubDarkAA = {
  ...githubDark,
  name: "github-dark-aa",
  tokenColors: (githubDark.tokenColors ?? []).map((rule) => {
    const rawScopes = rule.scope === undefined ? [] : [rule.scope].flat();
    const scopes = rawScopes.filter((scope): scope is string => typeof scope === "string");
    const isCommentRule = scopes.some((scope) => scope.includes("comment"));
    return isCommentRule && rule.settings?.foreground === "#6a737d"
      ? { ...rule, settings: { ...rule.settings, foreground: "#8b949e" } }
      : rule;
  }),
};

const oramaClientEntry = fileURLToPath(new URL("src/lib/orama-webmcp-client.ts", import.meta.url));
const oramaPackageEntry = fileURLToPath(
  new URL("node_modules/@orama/orama/dist/esm/index.js", import.meta.url),
);

const isFontBuild =
  process.env.GITHUB_ACTIONS === "true" &&
  Boolean(process.env.MAPLE_FONT_RELEASE_TAG) &&
  process.env.NODE_ENV !== "development";
// Loaded via createRequire (CJS entry) instead of an ESM import: the Vite config
// runner is closed before dynamic imports resolve, and loading the package unconditionally
// breaks local builds where cn-font-split's native binding cannot be downloaded.
const Font = isFontBuild
  ? (createRequire(import.meta.url)("vite-plugin-font") as typeof fontPlugin)
  : undefined;
const mapleFontModuleId = "virtual:blog-maple-font";
const resolvedMapleFontModuleId = `\0${mapleFontModuleId}`;
// Nerd Font glyphs are emitted at runtime via String.fromCodePoint in
// src/lib/icons.ts, so the scanners never see the raw Private Use Area
// characters. Whitelist them explicitly or the subsets drop the icons.
const iconGlyphCodePoints = ((): string[] => {
  try {
    const source = readFileSync(new URL("src/lib/icons.ts", import.meta.url), "utf8");
    const codePoints = [...source.matchAll(/glyph\(\s*0x(?<hex>[0-9a-f]+)\s*\)/giu)].map((match) =>
      Number.parseInt(match.groups!.hex, 16),
    );
    return [...new Set(codePoints)].map((codePoint) => String.fromCodePoint(codePoint));
  } catch {
    return [];
  }
})();
const projectRoot = process.cwd();
const mapleFontPath =
  findPreparedMapleFont(projectRoot) ??
  join(mapleFontInputDirectory(projectRoot), "MapleMonoNormal-NF-CN.ttf");
const postsDirectory = fileURLToPath(new URL("src/content/posts/", import.meta.url));
const fixturePostsDirectory = fileURLToPath(new URL("tests/fixtures/posts/", import.meta.url));
// Keep this allowlist in sync with src/content.config.ts: fixture posts are
// included in local/test builds and excluded when CI is set.
const postDirectories = process.env.CI ? [postsDirectory] : [postsDirectory, fixturePostsDirectory];

const listPostFiles = (directory: string): { id: string; path: string }[] =>
  // `src/content/posts` is empty until the content submodule is mounted, and
  // `readdirSync` would throw on the missing directory during a CI build.
  existsSync(directory)
    ? readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) {
          return listPostFiles(path);
        }
        if (!entry.isFile() || !/\.mdx?$/u.test(entry.name)) {
          return [];
        }
        const id = relative(directory, path)
          .replace(/\.mdx?$/u, "")
          .split(sep)
          .join("/");
        return [{ id, path }];
      })
    : [];

const isPreviewPost = (path: string): boolean => {
  const frontmatter = /^---\r?\n(?<frontmatter>[\s\S]*?)\r?\n---/u.exec(readFileSync(path, "utf8"))
    ?.groups?.frontmatter;
  if (!frontmatter) {
    return false;
  }
  const data = parseYaml(frontmatter) as { isPreview?: unknown };
  return data.isPreview === true;
};

const postFiles = postDirectories.flatMap(listPostFiles);
const previewPostRoutes = new Set(
  postFiles.filter(({ path }) => isPreviewPost(path)).map(({ id }) => `/posts/${id}/`),
);
const publicPostRoutes = new Set(
  postFiles.filter(({ path }) => !isPreviewPost(path)).map(({ id }) => `/posts/${id}/`),
);

const mapleFontEntryPlugin = {
  name: "blog-maple-font-entry",
  resolveId(id: string) {
    return id === mapleFontModuleId ? resolvedMapleFontModuleId : undefined;
  },
  load(id: string) {
    if (id !== resolvedMapleFontModuleId) {
      return undefined;
    }
    if (!isFontBuild) {
      return "export {};\n";
    }
    // Import the subset module for its side effect: it pulls in the generated
    // metrics/result CSS, which Astro bundles into the layout stylesheet so the
    // @font-face rules are actually loaded by the page.
    return `import "${mapleFontPath}?subsets";\n`;
  },
};

const mapleFontIntegration: AstroIntegration = {
  name: "blog-maple-font",
  hooks: {
    "astro:config:setup": ({ updateConfig }) => {
      if (isFontBuild && Font) {
        updateConfig({
          vite: {
            plugins: [
              Font.vite({
                scanFiles: ["src/**/*.{astro,md,mdx,ts,tsx,js,jsx,css}"],
                whiteList: iconGlyphCodePoints,
              }),
              mapleFontEntryPlugin,
            ],
          },
        });
      } else {
        updateConfig({
          vite: {
            plugins: [mapleFontEntryPlugin],
          },
        });
      }
    },
  },
};

const webmcpIntegration = isTelegramBuild
  ? undefined
  : astroWebMCP({
      collections: ["posts"],
      declarativeCSS: false,
      skills: false,
      search: {
        backend: "orama",
        oramaIndexUrl: "/search-index.json",
      },
    });
const webmcpSetup = webmcpIntegration?.hooks["astro:config:setup"];
if (webmcpIntegration && webmcpSetup) {
  webmcpIntegration.hooks["astro:config:setup"] = async (context) => {
    await webmcpSetup({
      ...context,
      config: { ...context.config, output: "static" },
      injectScript: (stage, content) => {
        // The integration ships the Orama import with Vite's ignore comment, which
        // leaves the bare specifier in the browser bundle. Let Vite resolve it so
        // the aliased client entry (with the Mandarin tokenizer) is bundled.
        const resolvedContent = content.includes("__WEBMCP_CONFIG__")
          ? content.replaceAll(/\/\*\s*@vite-ignore\s*\*\/\s*/gu, "")
          : content;
        const patchedContent = patchWebMcpNavigation(resolvedContent);
        return context.injectScript(stage === "head-inline" ? "page" : stage, patchedContent);
      },
    });
  };
}
const webmcpBuildDone = webmcpIntegration?.hooks["astro:build:done"];
if (webmcpIntegration && webmcpBuildDone) {
  webmcpIntegration.hooks["astro:build:done"] = async (context) => {
    await webmcpBuildDone(context);
    const manifestPath = join(fileURLToPath(context.dir), "_webmcp/manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
      collections: { name: string; count: number }[];
      entries: {
        url?: string;
        collection?: string;
        headings?: { id: string; text: string; level: number }[];
      }[];
    };
    manifest.entries = manifest.entries.filter(
      (entry) => entry.collection === "posts" && entry.url && publicPostRoutes.has(entry.url),
    );
    // Defensive: chrome headings must never become agent-facing section links,
    // even if a layout regression reintroduces an id-bearing dialog heading.
    for (const entry of manifest.entries) {
      if (entry.headings) {
        entry.headings = entry.headings.filter((heading) => heading.id !== "search-dialog-title");
      }
    }
    manifest.collections = manifest.collections.filter((collection) => collection.name === "posts");
    if (manifest.collections[0]) {
      manifest.collections[0].count = manifest.entries.length;
    }
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  };
}

export default defineConfig({
  adapter: node({ mode: "standalone" }),
  output: "server",
  // Overridable so the Codeberg Pages mirror can emit its own canonical URL;
  // defaults to the GitHub Pages site.
  site: process.env.SITE_URL ?? "https://real-lihua.github.io",
  // `astro-auto-import` must be initialized before the MDX integration so it can
  // inject imports into MDX files. The satteri processor is patched through its
  // shared `mdastPlugins`, so `.md` files stay untouched (they cannot use ESM).
  integrations: [
    ...(isTelegramBuild ? [telegramSdkIntegration()] : []),
    react(),
    AutoImport({ imports: ["./src/components/Icon.astro"] }),
    mdx(),
    mapleFontIntegration,
    ...(webmcpIntegration ? [webmcpIntegration] : []),
    ...(isTelegramBuild
      ? []
      : [
          sitemap({
            filter: (url) => !previewPostRoutes.has(new URL(url).pathname),
          }),
        ]),
  ],
  markdown: {
    processor: markdownProcessor,
    shikiConfig: {
      theme: githubDarkAA,
    },
  },
  vite: {
    plugins: [tailwindcss()],
    build: {
      // Font subsets must stay as separate WOFF2 files: `check:font-output`
      // rejects data: URLs, and a content change can shift the subset split so a
      // tail chunk drops below Vite's 4 kB inline threshold. Keep every font
      // file external and content-hashed.
      assetsInlineLimit: (filePath: string) => (/\.woff2?$/iu.test(filePath) ? false : undefined),
    },
    resolve: {
      alias: [
        { find: /^@orama\/orama$/u, replacement: oramaClientEntry },
        { find: /^@orama\/orama-real$/u, replacement: oramaPackageEntry },
      ],
    },
  },
});
