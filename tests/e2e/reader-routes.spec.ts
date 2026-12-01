import { expect, test } from "@playwright/test";

test("reader routes share navigation", async ({ page }) => {
  for (const route of ["/", "/posts/", "/search/", "/posts/first-reading/"]) {
    await page.goto(route);
    const navigation = page.getByRole("navigation", { name: "主导航" });
    await expect(navigation).toBeVisible();
    await expect(navigation.getByRole("link", { name: "首页" })).toHaveAttribute("href", "/");
    await expect(navigation.getByRole("link", { name: "文章", exact: true })).toHaveAttribute(
      "href",
      "/posts/",
    );
    await expect(navigation.getByRole("link", { name: "标签", exact: true })).toHaveAttribute(
      "href",
      "/tags/",
    );
    await expect(navigation.getByRole("link", { name: "浏览文章系列" })).toHaveAttribute(
      "href",
      "/series/",
    );
    await expect(navigation.getByRole("link", { name: "订阅 RSS" })).toHaveAttribute(
      "href",
      "/rss.xml",
    );
    await expect(navigation.getByRole("button", { name: "搜索" })).toHaveAttribute(
      "aria-haspopup",
      "dialog",
    );
  }
});

test("main navigation marks the current section", async ({ page }) => {
  await page.goto("/series/");
  const navigation = page.getByRole("navigation", { name: "主导航" });
  const tags = navigation.getByRole("link", { name: "标签", exact: true });
  const posts = navigation.getByRole("link", { name: "文章", exact: true });
  const series = navigation.getByRole("link", { name: "浏览文章系列" });
  await expect(series).toHaveAttribute("aria-current", "page");
  await expect(posts).not.toHaveAttribute("aria-current", "page");
  await expect(tags).not.toHaveAttribute("aria-current", "page");

  await page.goto("/tags/");
  await expect(tags).toHaveAttribute("aria-current", "page");
  await expect(posts).not.toHaveAttribute("aria-current", "page");

  await page.goto("/topics/reading/");
  await expect(tags).toHaveAttribute("aria-current", "page");
  await expect(posts).not.toHaveAttribute("aria-current", "page");
});

test("missing pages show a helpful page with a truthful 404 response", async ({ page }) => {
  const response = await page.goto("/this-page-does-not-exist/");

  expect(response?.status()).toBe(404);
  expect(response?.headers().server ?? "").not.toMatch(/iis/iu);
  await expect(page.getByRole("heading", { name: "页面未找到" })).toBeVisible();
  await expect(page.getByRole("link", { name: "返回首页" })).toHaveAttribute("href", "/");
});
