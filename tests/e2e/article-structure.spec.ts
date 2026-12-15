import { expect, test } from "@playwright/test";

test("article HTML exposes breadcrumb before title and hides inline tag list", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto("/posts/first-reading/");

    const structure = await page.evaluate(() => {
      const article = document.querySelector(".article");
      const breadcrumb = article?.querySelector(".article-breadcrumb");
      const back = article?.querySelector('.breadcrumb-back[href="/posts/"]');
      const tagSummary = article?.querySelector(".breadcrumb-tags > summary");
      const tagLink = article?.querySelector('.breadcrumb-tags-menu a[href="/tags/reading/"]');
      const title = article?.querySelector("h1");
      const body = article?.querySelector(".article-content");
      const breadcrumbBeforeTitle = Boolean(
        breadcrumb &&
        title &&
        breadcrumb.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      const titleBeforeBody = Boolean(
        title && body && title.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING,
      );

      return {
        titleId: title?.id ?? "",
        hasBack: Boolean(back),
        tagSummaryLabel: tagSummary?.getAttribute("aria-label") ?? "",
        hasTagLink: Boolean(tagLink),
        breadcrumbBeforeTitle,
        titleBeforeBody,
        hasInlineTopicNav: Boolean(article?.querySelector(".article-topics")),
        headings: [...document.querySelectorAll("h1, h2, h3")].map((heading) =>
          heading.textContent?.trim(),
        ),
      };
    });

    expect(structure.titleId).not.toBe("");
    expect(structure.hasBack).toBe(true);
    expect(structure.tagSummaryLabel).toBe("标签");
    expect(structure.hasTagLink).toBe(true);
    expect(structure.breadcrumbBeforeTitle).toBe(true);
    expect(structure.titleBeforeBody).toBe(true);
    expect(structure.hasInlineTopicNav).toBe(false);
    expect(structure.headings).not.toContain("站内查找");
  } finally {
    await context.close();
  }
});

test("WebMCP manifest headings come only from the article structure", async ({ request }) => {
  const manifestResponse = await request.get("/_webmcp/manifest.json");
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as {
    entries: {
      slug: string;
      headings?: { level: number; id: string; text: string }[];
    }[];
  };
  const entry = manifest.entries.find((item) => item.slug === "posts/first-reading");
  expect(entry).toBeDefined();
  expect(entry?.headings?.[0]?.text).toBe("把阅读留给一页纸");
  expect(entry?.headings?.some((heading) => heading.text === "站内查找")).toBe(false);

  const html = await (await request.get("/posts/first-reading/")).text();
  const htmlHeadings = [
    ...html.matchAll(
      /<h(?<level>[1-3])\s+id=["'](?<id>[^"']+)["'][^>]*>(?<text>[^<]+)<\/h\k<level>>/gu,
    ),
  ].map((match) => ({
    level: Number(match.groups!.level),
    id: match.groups!.id,
    text: match.groups!.text!.trim(),
  }));
  expect(entry?.headings).toEqual(htmlHeadings);
});
