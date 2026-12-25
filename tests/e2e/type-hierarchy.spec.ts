import { expect, test } from "@playwright/test";

test("article title is balanced and separated from the body by a hairline rule", async ({
  page,
}) => {
  await page.goto("/posts/first-reading/");

  const title = await page.locator("#article-title").evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      marginBottom: Number(style.marginBottom),
      tracking: Number(style.letterSpacing),
      wrap: style.getPropertyValue("text-wrap").trim(),
    };
  });

  expect(title.wrap).toBe("balance");
  expect(title.tracking).toBeLessThan(0);
  expect(title.marginBottom).toBeGreaterThanOrEqual(16);

  const boundary = await page.locator(".article-content").evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      borderStyle: style.borderTopStyle,
      borderWidth: style.borderTopWidth,
      marginTop: Number(style.marginTop),
      paddingTop: Number(style.paddingTop),
    };
  });

  expect(boundary.borderWidth).toBe("1px");
  expect(boundary.borderStyle).toBe("solid");
  expect(boundary.marginTop).toBeGreaterThanOrEqual(24);
  expect(boundary.paddingTop).toBeGreaterThanOrEqual(24);
});

test("article section headings are balanced and tracked tighter than body copy", async ({
  page,
}) => {
  await page.goto("/posts/first-reading/");

  const headings = await page.locator(".article-content h2").evaluateAll((elements) =>
    elements.map((element) => {
      const style = getComputedStyle(element);
      return {
        borderStyle: style.borderTopStyle,
        borderWidth: style.borderTopWidth,
        marginTop: Number(style.marginTop),
        paddingTop: Number(style.paddingTop),
        tracking: Number(style.letterSpacing),
        wrap: style.getPropertyValue("text-wrap").trim(),
      };
    }),
  );

  expect(headings.length).toBeGreaterThan(1);

  for (const heading of headings) {
    expect(heading.wrap).toBe("balance");
    expect(heading.tracking).toBeLessThan(0);
  }

  // The first section already follows the front-matter rule; only later
  // Sections get their own rule so the page does not double-rule the boundary.
  expect(headings[0].borderWidth).toBe("0px");
  expect(headings[1].borderWidth).toBe("1px");
  expect(headings[1].borderStyle).toBe("solid");
  expect(headings[1].paddingTop).toBeGreaterThanOrEqual(16);
  expect(headings[1].marginTop).toBeGreaterThanOrEqual(32);
});

test("archive titles lead muted descriptions and page intros", async ({ page }) => {
  await page.goto("/posts/");

  const title = await page
    .locator(".post-list h2")
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        marginBottom: Number(style.marginBottom),
        wrap: style.getPropertyValue("text-wrap").trim(),
      };
    });

  expect(title.wrap).toBe("balance");
  expect(title.marginBottom).toBeGreaterThanOrEqual(8);

  const descriptionInk = await page.evaluate(() => {
    const probe = document.createElement("p");
    probe.style.color = "var(--muted-foreground)";
    document.body.append(probe);
    const muted = getComputedStyle(probe).color;
    probe.remove();
    return {
      description: getComputedStyle(document.querySelector(".post-list article > p:last-child")!)
        .color,
      muted,
    };
  });

  expect(descriptionInk.description).toBe(descriptionInk.muted);

  await page.goto("/");
  const introInk = await page.evaluate(() => {
    const probe = document.createElement("p");
    probe.style.color = "var(--muted-foreground)";
    document.body.append(probe);
    const muted = getComputedStyle(probe).color;
    probe.remove();
    return {
      intro: getComputedStyle(document.querySelector(".page-intro > p:last-child")!).color,
      muted,
    };
  });

  expect(introInk.intro).toBe(introInk.muted);
});

test("page intro titles use the same balanced hierarchy at narrow widths", async ({ page }) => {
  await page.setViewportSize({ height: 700, width: 320 });
  await page.goto("/posts/");

  const title = await page.locator(".page-intro h1").evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      tracking: Number(style.letterSpacing),
      wrap: style.getPropertyValue("text-wrap").trim(),
    };
  });

  expect(title.wrap).toBe("balance");
  expect(title.tracking).toBeLessThan(0);
});
