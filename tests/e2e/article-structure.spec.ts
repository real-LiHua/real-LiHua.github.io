import { expect, test } from "@playwright/test";

interface ArticleStructure {
  hasBreadcrumb: boolean;
  hasInlineTopicNav: boolean;
  hasTagControl: boolean;
  hasTagLink: boolean;
  headings: (string | null)[];
  metaBeforeTitle: boolean;
  tagSummaryLabel: string;
  tagsAfterReadingTime: boolean;
  titleBeforeBody: boolean;
  titleId: string;
}

const position = (node: Node | null | undefined, reference: Node | null | undefined): boolean =>
  node !== null &&
  node !== undefined &&
  reference !== null &&
  reference !== undefined &&
  Boolean(node.compareDocumentPosition(reference) & Node.DOCUMENT_POSITION_FOLLOWING);

function capturesArticleStructure(): ArticleStructure {
  const article = document.querySelector(".article"),
    metaRow = article?.querySelector(".article-meta-row"),
    postMeta = article?.querySelector(".post-meta"),
    tagSummary = article?.querySelector(".article-tags > summary"),
    tagLink = article?.querySelector('.article-tags-menu a[href="/tags/reading/"]'),
    title = article?.querySelector("h1"),
    body = article?.querySelector(".article-content");

  return {
    hasBreadcrumb: Boolean(article?.querySelector(".article-breadcrumb")),
    hasInlineTopicNav: Boolean(article?.querySelector(".article-topics")),
    hasTagControl: Boolean(tagSummary),
    hasTagLink: Boolean(tagLink),
    headings: [...document.querySelectorAll("h1, h2, h3")].map((heading) =>
      heading.textContent.trim(),
    ),
    metaBeforeTitle: position(metaRow, title),
    tagSummaryLabel: tagSummary?.getAttribute("aria-label") ?? "",
    tagsAfterReadingTime: position(postMeta, tagSummary),
    titleBeforeBody: position(title, body),
    titleId: title?.id ?? "",
  };
}

test("article HTML places tags beside reading time and omits breadcrumb", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto("/posts/first-reading/");

    const structure = await page.evaluate(capturesArticleStructure);

    expect(structure.titleId).not.toBe("");
    expect(structure.hasBreadcrumb).toBe(false);
    expect(structure.hasTagControl).toBe(true);
    expect(structure.tagSummaryLabel).toBe("标签");
    expect(structure.hasTagLink).toBe(true);
    expect(structure.tagsAfterReadingTime).toBe(true);
    expect(structure.metaBeforeTitle).toBe(true);
    expect(structure.titleBeforeBody).toBe(true);
    expect(structure.hasInlineTopicNav).toBe(false);
    expect(structure.headings).not.toContain("站内查找");
  } finally {
    await context.close();
    await browser.close();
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
    },
    entry = manifest.entries.find((item) => item.slug === "posts/first-reading");

  expect(entry).toBeDefined();
  expect(entry?.headings?.[0]?.text).toBe("把阅读留给一页纸");
  expect(entry?.headings?.some((heading) => heading.text === "站内查找")).toBe(false);

  const htmlResponse = await request.get("/posts/first-reading/"),
    html = await htmlResponse.text(),
    htmlHeadings = [
      ...html.matchAll(
        /<h(?<level>[1-3])\s+id=["'](?<id>[^"']+)["'][^>]*>(?<text>[^<]+)<\/h\k<level>>/gu,
      ),
    ].map((match) => ({
      id: match.groups!.id,
      level: Number(match.groups!.level),
      text: match.groups!.text.trim(),
    }));

  expect(entry?.headings).toEqual(htmlHeadings);
});
