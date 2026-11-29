import { expect, test } from "@playwright/test";

test("article title is balanced and separated from the body by a hairline rule", async ({
  page,
}) => {
  await page.goto("/posts/first-reading/");

  const title = await page.locator("#article-title").evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      wrap: style.getPropertyValue("text-wrap").trim(),
      tracking: Number.parseFloat(style.letterSpacing),
      marginBottom: Number.parseFloat(style.marginBottom),
    };
  });
  expect(title.wrap).toBe("balance");
  expect(title.tracking).toBeLessThan(0);
  expect(title.marginBottom).toBeGreaterThanOrEqual(16);

  const boundary = await page.locator(".article-content").evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      borderWidth: style.borderTopWidth,
      borderStyle: style.borderTopStyle,
      marginTop: Number.parseFloat(style.marginTop),
      paddingTop: Number.parseFloat(style.paddingTop),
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
        wrap: style.getPropertyValue("text-wrap").trim(),
        tracking: Number.parseFloat(style.letterSpacing),
        borderWidth: style.borderTopWidth,
        borderStyle: style.borderTopStyle,
        paddingTop: Number.parseFloat(style.paddingTop),
        marginTop: Number.parseFloat(style.marginTop),
      };
    }),
  );
  expect(headings.length).toBeGreaterThan(1);

  for (const heading of headings) {
    expect(heading.wrap).toBe("balance");
    expect(heading.tracking).toBeLessThan(0);
  }

  // The first section already follows the front-matter rule; only later
  // sections get their own rule so the page does not double-rule the boundary.
  expect(headings[0]!.borderWidth).toBe("0px");
  expect(headings[1]!.borderWidth).toBe("1px");
  expect(headings[1]!.borderStyle).toBe("solid");
  expect(headings[1]!.paddingTop).toBeGreaterThanOrEqual(16);
  expect(headings[1]!.marginTop).toBeGreaterThanOrEqual(32);
});

test("archive titles lead muted descriptions and page intros", async ({ page }) => {
  await page.goto("/posts/");

  const title = await page
    .locator(".post-list h2")
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        wrap: style.getPropertyValue("text-wrap").trim(),
        marginBottom: Number.parseFloat(style.marginBottom),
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
      muted,
      description: getComputedStyle(document.querySelector(".post-list article > p:last-child")!)
        .color,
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
      muted,
      intro: getComputedStyle(document.querySelector(".page-intro > p:last-child")!).color,
    };
  });
  expect(introInk.intro).toBe(introInk.muted);
});

test("page intro titles use the same balanced hierarchy at narrow widths", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/posts/");

  const title = await page.locator(".page-intro h1").evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      wrap: style.getPropertyValue("text-wrap").trim(),
      tracking: Number.parseFloat(style.letterSpacing),
    };
  });
  expect(title.wrap).toBe("balance");
  expect(title.tracking).toBeLessThan(0);
});
