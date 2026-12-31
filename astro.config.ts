import { existsSync, readFileSync, readdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import mdx from "@astrojs/mdx";
import node from "@astrojs/node";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import githubDark from "@shikijs/themes/github-dark";
import tailwindcss from "@tailwindcss/vite";
import AutoImport from "astro-auto-import";
import astroWebMCP from "astro-webmcp";
import { defineConfig } from "astro/config";
import { parse as parseYaml } from "yaml";
import type { AstroIntegration } from "astro";
import type { fontPlugin } from "vite-plugin-font";

import { prepareMapleFont } from "./scripts/prepare-maple-font.mjs";
import {
  MAPLE_FONT_CACHE_DIRECTORY,
  findPreparedMapleFont,
  mapleFontInputDirectory,
} from "./src/lib/maple-font";
import { markdownProcessor } from "./src/lib/markdown";
import { telegramSdkIntegration } from "./src/lib/telegram-sdk";
import { patchWebMcpNavigation } from "./src/lib/webmcp-client-patch";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isFontPlugin = (value: unknown): value is typeof fontPlugin => {
  if (typeof value !== "function" && (typeof value !== "object" || value === null)) {
    return false;
  }
  return typeof Reflect.get(value, "vite") === "function";
};

interface WebManifestEntry {
  url?: string;
  collection?: string;
  headings?: { id: string; text: string; level: number }[];
}

interface WebManifest {
  collections: { name: string; count: number }[];
  entries: WebManifestEntry[];
}

const isManifestCollection = (value: unknown): value is { name: string; count: number } => {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.name === "string" && typeof value.count === "number";
};

const isManifestEntry = (value: unknown): value is WebManifestEntry => {
  if (!isRecord(value)) {
    return false;
  }
  if (
    (value.url !== undefined && typeof value.url !== "string") ||
    (value.collection !== undefined && typeof value.collection !== "string")
  ) {
    return false;
  }
  if (value.headings === undefined) {
    return true;
  }
  if (!Array.isArray(value.headings)) {
    return false;
  }
  return value.headings.every(
    (heading) =>
      isRecord(heading) &&
      typeof heading.id === "string" &&
      typeof heading.text === "string" &&
      typeof heading.level === "number",
  );
};

const isWebmcpManifest = (value: unknown): value is WebManifest => {
  if (!isRecord(value)) {
    return false;
  }
  const { collections, entries } = value;
  if (!Array.isArray(collections) || !Array.isArray(entries)) {
    return false;
  }
  return (
    collections.every((collection) => isManifestCollection(collection)) &&
    entries.every((entry) => isManifestEntry(entry))
  );
};

const syncWebmcpManifest = (manifest: WebManifest, publicPostRoutes: Set<string>): void => {
  manifest.entries = manifest.entries.filter(
    (entry) =>
      entry.collection === "posts" &&
      entry.url !== undefined &&
      entry.url !== "" &&
      publicPostRoutes.has(entry.url),
  );
  for (const entry of manifest.entries) {
    if (entry.headings) {
      entry.headings = entry.headings.filter((heading) => heading.id !== "search-dialog-title");
    }
  }
  manifest.collections = manifest.collections.filter((collection) => collection.name === "posts");
  const firstCollection = manifest.collections.at(0);
  if (firstCollection !== undefined) {
    firstCollection.count = manifest.entries.length;
  }
};

const isTelegramBuild = process.env.TELEGRAM_BUILD === "true",
  // GitHub Dark keeps code surfaces matching the design system, but its comment
  // Color (#6a737d, 3.05:1 on #24292e) fails WCAG AA. Swap comments to GitHub's
  // Current github-dark comment color (#8b949e, 4.77:1).
  githubDarkAA = {
    ...githubDark,
    name: "github-dark-aa",
    tokenColors: (githubDark.tokenColors ?? []).map((rule) => {
      const { scope, settings } = rule;
      const rawScopes = scope === undefined ? [] : [scope].flat(),
        scopes = rawScopes.filter((item): item is string => typeof item === "string"),
        isCommentRule = scopes.some((item) => item.includes("comment"));
      return isCommentRule && settings.foreground === "#6a737d"
        ? { ...rule, settings: { ...settings, foreground: "#8b949e" } }
        : rule;
    }),
  },
  oramaClientEntry = fileURLToPath(new URL("src/lib/orama-webmcp-client.ts", import.meta.url)),
  oramaPackageEntry = fileURLToPath(
    new URL("node_modules/@orama/orama/dist/esm/index.js", import.meta.url),
  ),
  isFontBuild =
    process.env.GITHUB_ACTIONS === "true" &&
    Boolean(process.env.MAPLE_FONT_RELEASE_TAG) &&
    process.env.NODE_ENV !== "development",
  // Loaded via createRequire (CJS entry) instead of an ESM import: the Vite config
  // Runner is closed before dynamic imports resolve, and loading the package unconditionally
  // Breaks local builds where cn-font-split's native binding cannot be downloaded.
  fontModule: unknown = isFontBuild
    ? createRequire(import.meta.url)("vite-plugin-font")
    : undefined,
  Font = isFontPlugin(fontModule) ? fontModule : undefined,
  mapleFontModuleId = "virtual:blog-maple-font",
  resolvedMapleFontModuleId = `\0${mapleFontModuleId}`,
  // Nerd Font glyphs are emitted at runtime via String.fromCodePoint in
  // Src/lib/icons.ts, so the scanners never see the raw Private Use Area
  // Characters. Whitelist them explicitly or the subsets drop the icons.
  iconGlyphCodePoints = ((): string[] => {
    try {
      const source = readFileSync(new URL("src/lib/icons.ts", import.meta.url), "utf8"),
        codePoints = [...source.matchAll(/glyph\(\s*0x(?<hex>[0-9a-f]+)\s*\)/giu)].flatMap(
          (match) => {
            const hex = match.groups?.hex;
            return hex === undefined ? [] : [Number.parseInt(hex, 16)];
          },
        );
      return [...new Set(codePoints)].map((codePoint) => String.fromCodePoint(codePoint));
    } catch {
      return [];
    }
  })(),
  projectRoot = process.cwd(),
  mapleFontPath =
    findPreparedMapleFont(projectRoot) ??
    join(mapleFontInputDirectory(projectRoot), "MapleMonoNormal-NF-CN.ttf"),
  postsDirectory = fileURLToPath(new URL("src/content/posts/", import.meta.url)),
  fixturePostsDirectory = fileURLToPath(new URL("tests/fixtures/posts/", import.meta.url)),
  // Keep this allowlist in sync with src/content.config.ts: fixture posts are
  // Included in local/test builds and excluded when CI is set.
  postDirectories =
    (process.env.CI ?? "") === "" ? [postsDirectory, fixturePostsDirectory] : [postsDirectory],
  listPostFiles = (directory: string): { id: string; path: string }[] =>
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
      : [],
  isPreviewPost = (path: string): boolean => {
    const frontmatter = /^---\r?\n(?<frontmatter>[\s\S]*?)\r?\n---/u.exec(
      readFileSync(path, "utf8"),
    )?.groups?.frontmatter;
    if (frontmatter === undefined || frontmatter === "") {
      return false;
    }
    const parsed: unknown = parseYaml(frontmatter);
    if (!isRecord(parsed)) {
      return false;
    }
    return parsed.isPreview === true;
  },
  postFiles = postDirectories.flatMap((directory) => listPostFiles(directory)),
  previewPostRoutes = new Set(
    postFiles.filter(({ path }) => isPreviewPost(path)).map(({ id }) => `/posts/${id}/`),
  ),
  publicPostRoutes = new Set(
    postFiles.filter(({ path }) => !isPreviewPost(path)).map(({ id }) => `/posts/${id}/`),
  ),
  mapleFontEntryPlugin = {
    load(id: string): string | undefined {
      if (id !== resolvedMapleFontModuleId) {
        return undefined;
      }
      if (!isFontBuild) {
        return "export {};\n";
      }
      // Import the subset module for its side effect: it pulls in the generated
      // Metrics/result CSS, which Astro bundles into the layout stylesheet so the
      // @font-face rules are actually loaded by the page.
      return `import "${findPreparedMapleFont(projectRoot) ?? mapleFontPath}?subsets";\n`;
    },
    name: "blog-maple-font-entry",
    resolveId(id: string): string | undefined {
      return id === mapleFontModuleId ? resolvedMapleFontModuleId : undefined;
    },
  },
  mapleFontIntegration: AstroIntegration = {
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
    name: "blog-maple-font",
  },
  webmcpIntegration = isTelegramBuild
    ? undefined
    : astroWebMCP({
        collections: ["posts"],
        declarativeCSS: false,
        search: {
          backend: "orama",
          oramaIndexUrl: "/search-index.json",
        },
        skills: false,
      }),
  webmcpSetup = webmcpIntegration?.hooks["astro:config:setup"];
if (isFontBuild && findPreparedMapleFont(projectRoot) === undefined) {
  // The codeberg and tgcloud jobs build without running `prepare:font` separately; ensure
  // the verified font is extracted before Vite font subsetting and OG rendering read it.
  await prepareMapleFont({ cacheDir: join(projectRoot, MAPLE_FONT_CACHE_DIRECTORY) });
}
if (webmcpIntegration && webmcpSetup) {
  webmcpIntegration.hooks["astro:config:setup"] = async (context): Promise<void> => {
    await webmcpSetup({
      ...context,
      config: { ...context.config, output: "static" },
      injectScript: (stage, content) => {
        // The integration ships the Orama import with Vite's ignore comment, which
        // Leaves the bare specifier in the browser bundle. Let Vite resolve it so
        // The aliased client entry (with the Mandarin tokenizer) is bundled.
        const resolvedContent = content.includes("__WEBMCP_CONFIG__")
            ? content.replaceAll(/\/\*\s*@vite-ignore\s*\*\/\s*/gu, "")
            : content,
          patchedContent = patchWebMcpNavigation(resolvedContent);
        context.injectScript(stage === "head-inline" ? "page" : stage, patchedContent);
      },
    });
  };
}
const webmcpBuildDone = webmcpIntegration?.hooks["astro:build:done"];
if (webmcpIntegration && webmcpBuildDone) {
  webmcpIntegration.hooks["astro:build:done"] = async (context): Promise<void> => {
    await webmcpBuildDone(context);
    const manifestPath = join(fileURLToPath(context.dir), "_webmcp/manifest.json"),
      parsed: unknown = JSON.parse(await readFile(manifestPath, "utf8"));
    if (!isWebmcpManifest(parsed)) {
      throw new Error(`Invalid Webmcp manifest: ${manifestPath}`);
    }
    syncWebmcpManifest(parsed, publicPostRoutes);
    await writeFile(manifestPath, JSON.stringify(parsed, null, 2));
  };
}

export default defineConfig({
  adapter: node({ mode: "standalone" }),
  // `astro-auto-import` must be initialized before the MDX integration so it can
  // Inject imports into MDX files. The satteri processor is patched through its
  // Shared `mdastPlugins`, so `.md` files stay untouched (they cannot use ESM).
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
  output: "server",
  // Overridable so the Codeberg Pages mirror can emit its own canonical URL;
  // Defaults to the GitHub Pages site.
  site: process.env.SITE_URL ?? "https://real-lihua.github.io",
  vite: {
    build: {
      // Font subsets must stay as separate WOFF2 files: `check:font-output`
      // Rejects data: URLs, and a content change can shift the subset split so a
      // Tail chunk drops below Vite's 4 kB inline threshold. Keep every font
      // File external and content-hashed.
      assetsInlineLimit: (filePath: string) => (/\.woff2?$/iu.test(filePath) ? false : undefined),
    },
    plugins: [tailwindcss()],
    resolve: {
      alias: [
        { find: /^@orama\/orama$/u, replacement: oramaClientEntry },
        { find: /^@orama\/orama-real$/u, replacement: oramaPackageEntry },
      ],
    },
  },
});
