import { expect, test } from "@playwright/test";

test("code and table controls use the uniform 2px focus ring at 3px offset", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 700 });
  await page.goto("/posts/first-reading/");

  const codeCopy = page.locator(".code-copy").first();
  await codeCopy.focus();
  expect(
    await codeCopy.evaluate((element) => {
      const style = getComputedStyle(element);
      return { width: style.outlineWidth, offset: style.outlineOffset };
    }),
  ).toEqual({ width: "2px", offset: "3px" });

  const table = page.locator(".table-scroll").first();
  await table.focus();
  expect(
    await table.evaluate((element) => {
      const style = getComputedStyle(element);
      return { width: style.outlineWidth, offset: style.outlineOffset };
    }),
  ).toEqual({ width: "2px", offset: "3px" });
});

test("code controls keep fixed light ink in both themes", async ({ page }) => {
  await page.goto("/posts/first-reading/");

  const inks = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "#e1e4e8";
    document.body.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();

    const light = {
      language: getComputedStyle(document.querySelector(".code-language")!).color,
      copy: getComputedStyle(document.querySelector(".code-copy")!).color,
    };
    document.documentElement.classList.add("dark");
    const dark = {
      language: getComputedStyle(document.querySelector(".code-language")!).color,
      copy: getComputedStyle(document.querySelector(".code-copy")!).color,
    };
    return { expected, light, dark };
  });

  expect(inks.light).toEqual({ language: inks.expected, copy: inks.expected });
  expect(inks.dark).toEqual({ language: inks.expected, copy: inks.expected });
});

test("article section headings use the recorded headline token", async ({ page }) => {
  await page.goto("/posts/first-reading/");

  const sizes = await page
    .locator(".article-content h2")
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      const probe = document.createElement("span");
      probe.style.fontSize = "1.35rem";
      probe.style.lineHeight = "1.35";
      document.body.append(probe);
      const expectedStyle = getComputedStyle(probe);
      const expected = {
        fontSize: expectedStyle.fontSize,
        lineHeight: expectedStyle.lineHeight,
      };
      probe.remove();
      return {
        actual: { fontSize: style.fontSize, lineHeight: style.lineHeight },
        expected,
      };
    });

  expect(sizes.actual).toEqual(sizes.expected);
});

test("header links share the quiet-button hover wash", async ({ page }) => {
  await page.goto("/posts/");
  const link = page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("link", { name: "文章", exact: true });
  const themeToggle = page.locator("[data-theme-toggle]");

  await link.hover();
  await expect
    .poll(() => link.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe("oklch(0.93 0.018 140)");
  const linkBackground = await link.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );

  await themeToggle.hover();
  await expect
    .poll(() => themeToggle.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe(linkBackground);
});

test("dark tokens match DESIGN.md and narrow pages have no forced minimum width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/posts/");

  const values = await page.evaluate(() => {
    document.documentElement.classList.add("dark");
    const rootStyle = getComputedStyle(document.documentElement);
    return {
      primaryForeground: rootStyle.getPropertyValue("--primary-foreground").trim(),
      accent: rootStyle.getPropertyValue("--accent").trim(),
      bodyMinWidth: getComputedStyle(document.body).minWidth,
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    };
  });

  expect(values.primaryForeground).toBe("oklch(98.5% .005 100)");
  expect(values.accent).toBe("oklch(29% .016 140)");
  expect(values.bodyMinWidth).not.toBe("320px");
  expect(values.documentWidth).toBeLessThanOrEqual(values.viewportWidth);
});

test("wide code is a labeled keyboard-scrollable region", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/posts/first-reading/");

  const region = await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>(".article-content .code-scroll");
    if (!element) {
      return null;
    }
    return {
      role: element.getAttribute("role"),
      label: element.getAttribute("aria-label"),
      tabIndex: element.tabIndex,
      scrollable: element.scrollWidth > element.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    };
  });

  expect(region).not.toBeNull();
  expect(region!.role).toBe("region");
  expect(region!.label).toContain("代码");
  expect(region!.tabIndex).toBe(0);
  expect(region!.scrollable).toBe(true);
  expect(region!.documentWidth).toBeLessThanOrEqual(region!.viewportWidth);
});
