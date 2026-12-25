import { expect, test } from "@playwright/test";

test("archive exposes available years without a tag section", async ({ page }) => {
  await page.goto("/posts/");

  await expect(page.getByRole("link", { name: "2026" })).toHaveAttribute(
    "href",
    "/posts/years/2026/",
  );
  await expect(page.getByRole("navigation", { name: "按主题浏览" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "主题" })).toHaveCount(0);
});

test("tags page lists every tag with its article count", async ({ page }) => {
  await page.goto("/tags/");

  await expect(page.getByRole("heading", { name: "标签" })).toBeVisible();

  await Promise.all(
    [
      ["阅读", "1 篇", "/tags/reading/"],
      ["写作", "3 篇", "/tags/writing/"],
      ["技术", "1 篇", "/tags/technology/"],
    ].map(async ([name, count, href]) => {
      const item = page.locator(".tag-list li", { has: page.getByRole("link", { name }) });

      return Promise.all([
        expect(item.getByRole("link", { name })).toHaveAttribute("href", href),
        expect(item.locator(".tag-count")).toHaveText(count),
      ]);
    }),
  );
});

test("archive groups browsing links separately from article results on all viewport sizes", async ({
  page,
}) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto("/posts/");

  const browseSection = page.getByRole("region", { name: "浏览文章" }),
    yearNavigation = browseSection.getByRole("navigation", { name: "按年份浏览" });

  await expect(yearNavigation.getByRole("link", { name: "2026" })).toBeVisible();
  await expect(browseSection.getByRole("link", { name: "阅读" })).toHaveCount(0);

  const desktopLayout = await page.evaluate(() => {
    const browseGrid = document.querySelector(".archive-browse-grid")!,
      columns = getComputedStyle(browseGrid).gridTemplateColumns.split(" ").length,
      intro = document.querySelector(".page-intro")!.getBoundingClientRect(),
      browse = document.querySelector(".archive-discovery")!.getBoundingClientRect(),
      listHeading = document.querySelector(".archive-list-heading")!.getBoundingClientRect();
    return {
      browseBottom: browse.bottom,
      columns,
      introGap: browse.top - intro.bottom,
      listTop: listHeading.top,
    };
  });

  expect(desktopLayout.columns).toBe(1);
  expect(desktopLayout.introGap).toBeGreaterThanOrEqual(24);
  expect(desktopLayout.listTop - desktopLayout.browseBottom).toBeGreaterThanOrEqual(32);

  await page.setViewportSize({ height: 812, width: 375 });
  const mobileColumns = await page
    .locator(".archive-browse-grid")
    .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);

  expect(mobileColumns).toBe(1);
  await expect(
    page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "订阅 RSS" }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("year archive lists only articles from the selected year", async ({ page }) => {
  await page.goto("/posts/years/2026/");

  const titles = await page.locator(".post-list h2").allTextContents();

  expect(titles).toEqual([
    "把阅读留给一页纸",
    "关于慢慢整理的笔记",
    "代码片段的阅读节奏",
    "把复杂问题拆成小步骤",
  ]);
  await expect(page.getByRole("link", { exact: true, name: "文章" })).toHaveAttribute(
    "href",
    "/posts/",
  );
});

test("topic archive lists only articles assigned to that topic", async ({ page }) => {
  await page.goto("/tags/writing/");

  const titles = await page.locator(".post-list h2").allTextContents();

  expect(titles).toEqual(["关于慢慢整理的笔记", "代码片段的阅读节奏", "把复杂问题拆成小步骤"]);
  await expect(page.getByRole("heading", { name: "写作" })).toBeVisible();
});

test("unknown year and topic routes return truthful 404 responses", async ({ page }) => {
  const yearResponse = await page.goto("/posts/years/1999/");

  expect(yearResponse?.status()).toBe(404);

  const tagResponse = await page.goto("/tags/unassigned/");

  expect(tagResponse?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "页面未找到" })).toBeVisible();
});

test("article pages link to immediate older and newer articles", async ({ page }) => {
  await page.goto("/posts/reading-code-samples/");

  await expect(page.getByRole("link", { name: /上一篇.*把复杂问题拆成小步骤/u })).toHaveAttribute(
    "href",
    "/posts/small-steps/",
  );
  await expect(page.getByRole("link", { name: /下一篇.*关于慢慢整理的笔记/u })).toHaveAttribute(
    "href",
    "/posts/notes-on-making/",
  );
});

test("chronological boundary articles omit the unavailable direction", async ({ page }) => {
  await page.goto("/posts/first-reading/");

  await expect(page.getByRole("link", { name: /上一篇.*关于慢慢整理的笔记/u })).toHaveAttribute(
    "href",
    "/posts/notes-on-making/",
  );
  await expect(page.getByText("下一篇")).toHaveCount(0);

  await page.goto("/posts/small-steps/");

  await expect(page.getByRole("link", { name: /下一篇.*代码片段的阅读节奏/u })).toHaveAttribute(
    "href",
    "/posts/reading-code-samples/",
  );
  await expect(page.getByText("上一篇")).toHaveCount(0);
});

test("series archive uses authored order and series links stay separate from chronology", async ({
  page,
}) => {
  await page.goto("/series/quiet-reading/");

  const seriesTitles = await page.locator(".post-list h2").allTextContents();

  expect(seriesTitles).toEqual(["关于慢慢整理的笔记", "代码片段的阅读节奏"]);
  await expect(page.getByRole("link", { name: "关于慢慢整理的笔记" })).toHaveAttribute(
    "href",
    "/posts/notes-on-making/",
  );
  await expect(page.getByText("第 1 篇 · 2026-10-28")).toBeVisible();
  await expect(page.getByRole("link", { name: "代码片段的阅读节奏" })).toHaveAttribute(
    "href",
    "/posts/reading-code-samples/",
  );
  await expect(page.getByText("第 2 篇 · 2026-10-20")).toBeVisible();

  await page.goto("/posts/notes-on-making/");

  await expect(page.getByRole("link", { name: /系列下一篇.*代码片段的阅读节奏/u })).toHaveAttribute(
    "href",
    "/posts/reading-code-samples/",
  );
  await expect(page.getByRole("link", { name: /下一篇.*把阅读留给一页纸/u })).toHaveAttribute(
    "href",
    "/posts/first-reading/",
  );

  await page.goto("/posts/first-reading/");

  await expect(page.locator("[data-series-navigation]")).toHaveCount(0);
});
