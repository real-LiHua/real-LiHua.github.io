import { describe, expect, it } from "vite-plus/test";

import { load, search } from "@orama/orama";

import {
  type SearchablePost,
  buildSearchIndex,
  createSearchDatabase,
  stripMarkdownForSearch,
} from "../../src/lib/search";
import { searchProperties } from "../../src/lib/search-config";

const posts: SearchablePost[] = [
  {
    body: "## 阅读界面\n\n阅读界面尽量保持安静：**舒适的行宽**，以及不会打断正文的导航。",
    data: {
      description: "一个用于展示文章列表与阅读版式的示例条目。",
      tags: [{ name: "阅读" }],
      title: "把阅读留给一页纸",
    },
    id: "first-reading",
  },
  {
    body: "## 代码示例\n\n```ts\nconst answer = 42;\n```\n\n让代码片段保持易读。",
    data: {
      description: "让代码示例保持易读，也让上下文留在读者视线里。",
      tags: [{ name: "技术" }, { name: "写作" }],
      title: "代码片段的阅读节奏",
    },
    id: "reading-code-samples",
  },
  {
    body: "关于慢慢整理的笔记，用来检查常见虚词不会把无关文章带进结果。",
    data: {
      description: "用于展示文章索引与首页摘要的另一条示例内容。",
      tags: [{ name: "写作" }],
      title: "关于慢慢整理的笔记",
    },
    id: "notes-on-making",
  },
];

async function createLoadedDatabase(): Promise<ReturnType<typeof createSearchDatabase>> {
  const database = createSearchDatabase();
  const index = await buildSearchIndex(posts);
  load(database, index);
  return database;
}

describe("strip markdown for search", () => {
  it("keeps prose and drops markdown syntax, link targets, and comments", () => {
    expect.hasAssertions();

    const text = stripMarkdownForSearch(
      "## 标题\n\n**重点**与[链接](https://example.com)。\n\n![预览图](/preview-image.svg)\n\n<!-- 注释 -->\n\n```ts\nconst answer = 42;\n```",
    );

    expect(text).toMatch(/标题/u);
    expect(text).toMatch(/重点/u);
    expect(text).toMatch(/链接/u);
    expect(text).toMatch(/const answer = 42/u);
    expect(text).not.toMatch(/example\.com|preview-image\.svg|\*\*|##|```|注释/u);
  }, 10_000);

  it("keeps the literal text of inline code", () => {
    expect.hasAssertions();

    const text = stripMarkdownForSearch("用 `snake_case` 和 `a*b` 命名。");

    expect(text).toMatch(/snake_case/u);
    expect(text).toMatch(/a\*b/u);
  }, 10_000);
});

describe("orama search index", () => {
  it("matches a multi-word Chinese query with the Mandarin tokenizer", async () => {
    expect.hasAssertions();

    const database = await createLoadedDatabase(),
      results = await search(database as Parameters<typeof search>[0], {
        properties: [...searchProperties],
        term: "舒适的行宽",
        tolerance: 0,
      });

    expect(results.hits[0]?.document.url).toBe("/posts/first-reading/");
  }, 10_000);

  it("does not match a query that only shares a common particle", async () => {
    expect.hasAssertions();

    const database = await createLoadedDatabase(),
      results = await search(database as Parameters<typeof search>[0], {
        properties: [...searchProperties],
        term: "舒适的行宽",
        tolerance: 0,
      });

    expect(results.count).toBe(1);
  }, 10_000);

  it("matches a query made only of a stop word", async () => {
    expect.hasAssertions();

    const database = await createLoadedDatabase(),
      results = await search(database as Parameters<typeof search>[0], {
        properties: [...searchProperties],
        term: "一",
        tolerance: 0,
      });

    expect(results.count).toBeGreaterThan(0);
    expect(results.hits.some((hit) => hit.document.url === "/posts/first-reading/")).toBe(true);
  }, 10_000);
});
