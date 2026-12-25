import { type Page, expect, test } from "@playwright/test";

const checkReaderLegibility = async (page: Page): Promise<void> => {
  await expect(page.getByRole("navigation", { name: "主导航" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "把阅读留给一页纸" })).toBeVisible();

  const layout = await page.evaluate(() => {
    const article = document.querySelector<HTMLElement>(".article");
    return {
      articleFontSize: article ? Number(getComputedStyle(article).fontSize) : 0,
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
    };
  });

  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
  expect(layout.articleFontSize).toBeGreaterThanOrEqual(18);
};

test("reader pages remain legible and fit desktop and narrow viewports", async ({ page }) => {
  await page.setViewportSize({ height: 800, width: 1280 });
  await page.goto("/posts/first-reading/");
  await checkReaderLegibility(page);

  await page.setViewportSize({ height: 800, width: 360 });
  await page.goto("/posts/first-reading/");
  await checkReaderLegibility(page);

  await page.setViewportSize({ height: 720, width: 320 });
  await page.goto("/posts/first-reading/");
  await checkReaderLegibility(page);
});

test("main navigation shows eight controls in four columns on narrow screens", async ({ page }) => {
  await page.setViewportSize({ height: 700, width: 320 });
  await page.goto("/posts/");

  const layout = await page.getByRole("navigation", { name: "主导航" }).evaluate((navigation) => {
    const controls = [...navigation.children].filter(
      (child) => getComputedStyle(child).position !== "absolute",
    );
    const rows = new Set(
      controls.map((control) => {
        const bounds = control.getBoundingClientRect();
        return Math.round(bounds.top + bounds.height / 2);
      }),
    );
    return {
      columns: getComputedStyle(navigation).gridTemplateColumns.split(" ").length,
      controls: controls.length,
      rows: rows.size,
    };
  });

  expect(layout).toEqual({ columns: 4, controls: 8, rows: 2 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
