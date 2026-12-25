import { describe, expect, it } from "vite-plus/test";

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pagesDirectory = fileURLToPath(new URL("../../src/pages", import.meta.url)),
  pageExtension = /\.(?:astro|mdx|ts)$/u,
  listPageFiles = async (directory: string): Promise<string[]> => {
    const entries = await readdir(directory, { withFileTypes: true });
    const nested = await Promise.all(
      entries.map(async (entry) => {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          return listPageFiles(entryPath);
        }
        return entry.isFile() && pageExtension.test(entry.name) ? [entryPath] : [];
      }),
    );
    return nested.flat();
  };

describe("static deployment pages", () => {
  // Both deploy jobs upload `dist/client` only. A page without `prerender` is
  // Served by the Node adapter during tests, so the missing static HTML goes
  // Unnoticed until the deployed URL 404s.
  it("prerenders every page route", async () => {
    expect.hasAssertions();

    const pages = await listPageFiles(pagesDirectory);
    const sources = await Promise.all(pages.map(async (pagePath) => readFile(pagePath, "utf8")));
    const missing = pages
      .filter((pagePath, index) => !/export const prerender = true;/u.test(sources[index]))
      .map((pagePath) => path.relative(pagesDirectory, pagePath));

    expect(missing).toStrictEqual([]);
  }, 10_000);
});
