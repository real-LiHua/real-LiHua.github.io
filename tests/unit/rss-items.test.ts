import { describe, expect, it } from "vite-plus/test";

import { createRssItems } from "../../src/lib/rss-items";

describe("rss item ordering", () => {
  it("orders entries by publication date", () => {
    expect.hasAssertions();

    const items = createRssItems(
      [
        {
          data: {
            description: "Older description",
            publishedAt: new Date("2026-01-01"),
            title: "Older article",
          },
          id: "older",
        },
        {
          data: {
            description: "Newer description",
            publishedAt: new Date("2026-02-01"),
            title: "Newer article",
          },
          id: "newer",
        },
      ],
      new URL("https://example.test/"),
    );

    expect(
      items.map(({ title, link, description, pubDate }) => ({
        description,
        link,
        pubDate,
        title,
      })),
    ).toStrictEqual([
      {
        description: "Newer description",
        link: "https://example.test/posts/newer/",
        pubDate: new Date("2026-02-01"),
        title: "Newer article",
      },
      {
        description: "Older description",
        link: "https://example.test/posts/older/",
        pubDate: new Date("2026-01-01"),
        title: "Older article",
      },
    ]);
  }, 10_000);
});
