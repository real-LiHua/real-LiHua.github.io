import { expect, test } from "@playwright/test";

test("home and archive list articles from the content collection", async ({ page }) => {
  for (const route of ["/", "/posts/"]) {
    await page.goto(route);

    const articles = page.locator(".post-list article");
    await expect(articles).toHaveCount(4);

    for (const article of await articles.all()) {
      await expect(article.getByRole("link")).toHaveAttribute("href", /^\/posts\/[^/]+\/$/u);
    }
  }
});

test("each collection entry has a rendered article route", async ({ page }) => {
  await page.goto("/posts/");
  const entries = await page.locator(".post-list article h2 a").evaluateAll((links) =>
    links.map((link) => ({
      title: link.textContent?.trim() ?? "",
      href: (link as HTMLAnchorElement).href,
    })),
  );

  for (const { href, title } of entries) {
    await page.goto(href);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.locator(".article-content").locator("> *").first()).toBeVisible();
  }
});

test("Orama indexes articles from the content collection", async ({ page }) => {
  await page.goto("/search/");
  const searchPage = page.locator("main");
  await searchPage.getByRole("searchbox", { name: "搜索文章" }).fill("舒适的行宽");
  await searchPage.getByRole("button", { name: "搜索" }).click();

  await expect(searchPage.getByRole("link", { name: "把阅读留给一页纸" })).toHaveAttribute(
    "href",
    "/posts/first-reading/",
  );
});
