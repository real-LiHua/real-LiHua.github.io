import { expect, test } from "@playwright/test";

test("outline lists article headings and supports opening, closing, and navigation", async ({
  page,
}) => {
  await page.setViewportSize({ height: 700, width: 400 });
  await page.goto("/posts/first-reading/");

  const toggle = page.locator("[data-outline-toggle]"),
    outline = page.getByRole("navigation", { name: "文章目录" });

  await expect(page.getByRole("button", { name: "打开文章目录" })).toHaveCount(1);
  await expect(outline).toBeHidden();

  await toggle.focus();
  await page.keyboard.press("Enter");

  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(outline.getByRole("link")).toHaveCount(3);

  const headingId = await page.locator(".article-content h2").first().getAttribute("id");

  expect(headingId).toBeTruthy();

  await outline.getByRole("link").nth(1).click();

  expect(new URL(page.url()).hash).toBe(`#${encodeURIComponent(headingId!)}`);
  await expect(outline).toBeVisible();

  const closeToggle = page.getByRole("button", { name: "关闭文章目录" });
  await closeToggle.focus();
  await page.keyboard.press("Space");

  await expect(outline).toBeHidden();
});

test("outline highlights the reading section and uses viewport-specific defaults", async ({
  page,
}) => {
  await page.setViewportSize({ height: 720, width: 1280 });
  await page.goto("/posts/first-reading/");

  const toggle = page.getByRole("button", { name: "关闭文章目录" }),
    outline = page.getByRole("navigation", { name: "文章目录" });

  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(outline).toBeVisible();

  const heading = page.locator(".article-content h2").first(),
    id = await heading.getAttribute("id"),
    activeLink = outline.locator(`a[href="#${id}"]`);
  await heading.evaluate((element) => {
    window.scrollTo(
      0,
      element.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.3,
    );
  });

  await expect(activeLink).toHaveAttribute("aria-current", "location");

  await page.setViewportSize({ height: 700, width: 400 });
  await page.reload();

  await expect(page.getByRole("button", { name: "打开文章目录" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(page.getByRole("navigation", { name: "文章目录" })).toBeHidden();
});

test("outline nests subsection links under their nearest parent heading", async ({ page }) => {
  await page.setViewportSize({ height: 700, width: 400 });
  await page.goto("/posts/small-steps/");

  const outline = page.getByRole("navigation", { name: "文章目录" });
  await page.getByRole("button", { name: "打开文章目录" }).click();

  const parent = outline.getByRole("link", { name: "从一个问题开始" });

  await expect(parent.locator("xpath=..").locator("ul")).toContainText("先验证一个小步骤");
  await expect(
    parent.locator("xpath=..").locator("ul").getByRole("link", {
      name: "先验证一个小步骤",
    }),
  ).toHaveAttribute("href", "#先验证一个小步骤");
});

test("outline can be dragged with the pointer without toggling and stays in the viewport", async ({
  page,
}) => {
  await page.setViewportSize({ height: 700, width: 400 });
  await page.goto("/posts/first-reading/");

  const toggle = page.getByRole("button", { name: "打开文章目录" }),
    initial = await toggle.boundingBox();

  expect(initial).not.toBeNull();

  await page.mouse.move(initial!.x + initial!.width / 2, initial!.y + initial!.height / 2);
  await page.mouse.down();
  await page.mouse.move(395, 695, { steps: 6 });
  await page.mouse.up();

  const moved = await toggle.boundingBox();

  expect(moved).not.toBeNull();
  expect(moved!.x).toBeGreaterThan(initial!.x);
  expect(moved!.x + moved!.width).toBeLessThanOrEqual(400);
  expect(moved!.y + moved!.height).toBeLessThanOrEqual(700);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("back-to-top sits below the outline toggle and returns to the top", async ({ page }) => {
  await page.setViewportSize({ height: 700, width: 400 });
  await page.goto("/posts/first-reading/");

  const backToTop = page.getByRole("button", { name: "返回顶部" });

  await expect(backToTop).toBeVisible();

  const placement = await page.evaluate(() => {
    const toggleRect = document.querySelector("[data-outline-toggle]")!.getBoundingClientRect(),
      backRect = document.querySelector("[data-back-to-top]")!.getBoundingClientRect();
    return {
      backCenter: backRect.left + backRect.width / 2,
      gap: backRect.top - toggleRect.bottom,
      toggleCenter: toggleRect.left + toggleRect.width / 2,
    };
  });

  expect(placement.gap).toBeGreaterThanOrEqual(20);
  expect(placement.backCenter).toBeCloseTo(placement.toggleCenter, 0);

  await page.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
  });

  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  await backToTop.click();

  await expect.poll(async () => page.evaluate(() => window.scrollY)).toBe(0);
});

test("back-to-top follows a dragged outline toggle and stays inside the viewport", async ({
  page,
}) => {
  await page.setViewportSize({ height: 700, width: 400 });
  await page.goto("/posts/first-reading/");

  const toggle = page.locator("[data-outline-toggle]"),
    backToTop = page.locator("[data-back-to-top]"),
    initial = await toggle.boundingBox();

  expect(initial).not.toBeNull();

  await page.mouse.move(initial!.x + initial!.width / 2, initial!.y + initial!.height / 2);
  await page.mouse.down();
  await page.mouse.move(395, 695, { steps: 6 });
  await page.mouse.up();

  const placement = await page.evaluate(() => {
    const toggleRect = document.querySelector("[data-outline-toggle]")!.getBoundingClientRect(),
      backRect = document.querySelector("[data-back-to-top]")!.getBoundingClientRect();
    return {
      backBottom: backRect.bottom,
      gap: backRect.top - toggleRect.bottom,
      viewportHeight: window.innerHeight,
    };
  });

  expect(placement.gap).toBeGreaterThanOrEqual(20);
  expect(placement.backBottom).toBeLessThanOrEqual(placement.viewportHeight);
  await expect(backToTop).toBeVisible();
});
