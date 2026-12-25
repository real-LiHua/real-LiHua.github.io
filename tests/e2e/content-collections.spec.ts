import { type Page, expect, test } from "@playwright/test";

async function checkRouteArticles(page: Page, route: string): Promise<void> {
  await page.goto(route);

  const articles = page.locator(".post-list article");

  await expect(articles).toHaveCount(4);

  const checks: Promise<unknown>[] = [];
  for (const article of await articles.all()) {
    checks.push(expect(article.getByRole("link")).toHaveAttribute("href", /^\/posts\/[^/]+\/$/u));
  }
  await Promise.all(checks);
}

test("home and archive list articles from the content collection", async ({ page }) => {
  await checkRouteArticles(page, "/");
  await checkRouteArticles(page, "/posts/");
});

test("each collection entry has a rendered article route", async ({ page }) => {
  await page.goto("/posts/");
  const entries = await page.locator(".post-list article h2 a").evaluateAll((links) =>
    links.map((link) => {
      const anchor = link as HTMLAnchorElement;
      return {
        href: anchor.href,
        title: anchor.textContent.trim(),
      };
    }),
  );

  for (const { href, title } of entries) {
    await page.goto(href);

    const heading = page.getByRole("heading", { level: 1, name: title });

    await expect(heading).toBeVisible();
    await expect(page.locator(".article-content").locator("> *").first()).toBeVisible();
  }
});

test("Orama indexes articles from the content collection", async ({ page }) => {
  await page.goto("/search/");
  const searchPage = page.locator("main");
  await searchPage.getByRole("searchbox", { name: "搜索文章" }).fill("舒适的行宽");
  await searchPage.getByRole("button", { name: "搜索" }).click();

  const firstReading = searchPage.getByRole("link", {
    name: "把阅读留给一页纸",
  });

  await expect(firstReading).toHaveAttribute("href", "/posts/first-reading/");
});
