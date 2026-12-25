import { expect, test } from "@playwright/test";

test("code and table controls use the uniform 2px focus ring at 3px offset", async ({ page }) => {
  await page.setViewportSize({ height: 700, width: 400 });
  await page.goto("/posts/first-reading/");

  const codeCopy = page.locator(".code-copy").first();
  await codeCopy.focus();

  expect(
    await codeCopy.evaluate((element) => {
      const style = getComputedStyle(element);
      return { offset: style.outlineOffset, width: style.outlineWidth };
    }),
  ).toEqual({ offset: "3px", width: "2px" });

  const table = page.locator(".table-scroll").first();
  await table.focus();

  expect(
    await table.evaluate((element) => {
      const style = getComputedStyle(element);
      return { offset: style.outlineOffset, width: style.outlineWidth };
    }),
  ).toEqual({ offset: "3px", width: "2px" });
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
      copy: getComputedStyle(document.querySelector(".code-copy")!).color,
      language: getComputedStyle(document.querySelector(".code-language")!).color,
    };
    document.documentElement.classList.add("dark");
    const dark = {
      copy: getComputedStyle(document.querySelector(".code-copy")!).color,
      language: getComputedStyle(document.querySelector(".code-language")!).color,
    };
    return { dark, expected, light };
  });

  expect(inks.light).toEqual({ copy: inks.expected, language: inks.expected });
  expect(inks.dark).toEqual({ copy: inks.expected, language: inks.expected });
});

test("article section headings use the recorded headline token", async ({ page }) => {
  await page.goto("/posts/first-reading/");

  const sizes = await page
    .locator(".article-content h2")
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element),
        probe = document.createElement("span");
      probe.style.fontSize = "1.35rem";
      probe.style.lineHeight = "1.35";
      document.body.append(probe);
      const expectedStyle = getComputedStyle(probe),
        expected = {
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
      .getByRole("link", { exact: true, name: "文章" }),
    themeToggle = page.locator("[data-theme-toggle]");

  await link.hover();

  await expect
    .poll(async () => link.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe("oklch(0.93 0.018 140)");

  const linkBackground = await link.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );

  await themeToggle.hover();

  await expect
    .poll(async () => themeToggle.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe(linkBackground);
});

test("dark tokens match DESIGN.md and narrow pages have no forced minimum width", async ({
  page,
}) => {
  await page.setViewportSize({ height: 700, width: 320 });
  await page.goto("/posts/");

  const values = await page.evaluate(() => {
    document.documentElement.classList.add("dark");
    const rootStyle = getComputedStyle(document.documentElement);
    return {
      accent: rootStyle.getPropertyValue("--accent").trim(),
      bodyMinWidth: getComputedStyle(document.body).minWidth,
      documentWidth: document.documentElement.scrollWidth,
      primaryForeground: rootStyle.getPropertyValue("--primary-foreground").trim(),
      viewportWidth: window.innerWidth,
    };
  });

  expect(values.primaryForeground).toBe("oklch(98.5% .005 100)");
  expect(values.accent).toBe("oklch(29% .016 140)");
  expect(values.bodyMinWidth).not.toBe("320px");
  expect(values.documentWidth).toBeLessThanOrEqual(values.viewportWidth);
});

test("wide code is a labeled keyboard-scrollable region", async ({ page }) => {
  await page.setViewportSize({ height: 700, width: 320 });
  await page.goto("/posts/first-reading/");

  const region = await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>(".article-content .code-scroll");
    if (!element) {
      return null;
    }
    return {
      documentWidth: document.documentElement.scrollWidth,
      label: element.getAttribute("aria-label"),
      role: element.getAttribute("role"),
      scrollable: element.scrollWidth > element.clientWidth,
      tabIndex: element.tabIndex,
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
