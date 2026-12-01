import { expect, test } from "@playwright/test";

test("reader pages remain legible and fit desktop and narrow viewports", async ({ page }) => {
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 360, height: 800 },
    { width: 320, height: 720 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/posts/first-reading/");
    await expect(page.getByRole("navigation", { name: "主导航" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "把阅读留给一页纸" })).toBeVisible();

    const layout = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
      articleFontSize: Number.parseFloat(
        getComputedStyle(document.querySelector(".article")!).fontSize,
      ),
    }));

    expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
    expect(layout.articleFontSize).toBeGreaterThanOrEqual(18);
  }
});

test("main navigation shows eight controls in four columns on narrow screens", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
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
