import { expect, test } from "@playwright/test";

test("article HTML exposes the title anchor and topics before the body without scripts", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto("/posts/first-reading/");

    const structure = await page.evaluate(() => {
      const article = document.querySelector(".article");
      const title = article?.querySelector("h1");
      const topic = article?.querySelector('a[href="/topics/reading/"]');
      const body = article?.querySelector(".article-content");
      const topicFollowsTitle = Boolean(
        title && topic && title.compareDocumentPosition(topic) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      const bodyFollowsTopic = Boolean(
        topic && body && topic.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING,
      );

      return {
        titleId: title?.id ?? "",
        topicsFollowTitle: topicFollowsTitle,
        bodyFollowsTopics: bodyFollowsTopic,
        headings: [...document.querySelectorAll("h1, h2, h3")].map((heading) =>
          heading.textContent?.trim(),
        ),
      };
    });

    expect(structure.titleId).not.toBe("");
    expect(structure.topicsFollowTitle).toBe(true);
    expect(structure.bodyFollowsTopics).toBe(true);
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
