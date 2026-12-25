import { describe, expect, it } from "vite-plus/test";

import { buildArticleMetadata } from "../../src/lib/article-metadata";

const publishedAt = new Date("2026-11-04T00:00:00.000Z");

describe("article metadata mapping", () => {
  it("maps the series title to section and topic names to tags", () => {
    expect.hasAssertions();

    const metadata = buildArticleMetadata(
      {
        publishedAt,
        series: { title: "安静阅读笔记" },
        tags: [{ name: "技术" }, { name: "写作" }],
      },
      { author: "李华" },
    );

    expect(metadata.author).toBe("李华");
    expect(metadata.section).toBe("安静阅读笔记");
    expect(metadata.tags).toStrictEqual(["技术", "写作"]);
  }, 10_000);

  it("omits section when the post has no series", () => {
    expect.hasAssertions();

    const metadata = buildArticleMetadata({ publishedAt, tags: [{ name: "阅读" }] });

    expect(metadata.section).toBeUndefined();
    expect(metadata.tags).toStrictEqual(["阅读"]);
  }, 10_000);
});

describe("article metadata dates", () => {
  it("uses the resolved modification time and falls back to the publication time", () => {
    expect.hasAssertions();

    const createdAt = new Date("2026-11-09T22:47:14.000Z"),
      updatedAt = new Date("2026-11-12T10:39:24.000Z");

    expect(buildArticleMetadata({ publishedAt: createdAt, tags: [], updatedAt })).toStrictEqual({
      modifiedTime: updatedAt,
      publishedTime: createdAt,
      tags: [],
    });

    expect(buildArticleMetadata({ publishedAt, tags: [] })).toStrictEqual({
      modifiedTime: publishedAt,
      publishedTime: publishedAt,
      tags: [],
    });
  }, 10_000);

  it("drops a blank author and blank topic names", () => {
    expect.hasAssertions();

    const metadata = buildArticleMetadata(
      { publishedAt, tags: [{ name: "  " }, { name: " 阅读 " }] },
      { author: "   " },
    );

    expect(metadata.author).toBeUndefined();
    expect(metadata.tags).toStrictEqual(["阅读"]);
  }, 10_000);
});
