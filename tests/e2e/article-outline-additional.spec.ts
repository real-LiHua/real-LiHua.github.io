import { type Page, expect, test } from "@playwright/test";

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const scrollToElement = (element: Element): void => {
  window.scrollTo(
    0,
    element.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.3,
  );
};

const reorderActiveLinkLast = (activeLink: Element): void => {
  const list = activeLink.closest("ul")!,
    item = activeLink.closest("li")!;
  for (let index = 0; index < 30; index += 1) {
    const filler = document.createElement("li");
    filler.textContent = `目录占位 ${index + 1}`;
    list.prepend(filler);
  }
  list.append(item);
};

const evaluateOutlineBounds = async (
  page: Page,
): Promise<{
  panelBottom: number;
  panelLeft: number;
  panelRight: number;
  panelTop: number;
  toggleBottom: number;
  toggleLeft: number;
  toggleRight: number;
  toggleTop: number;
  viewportHeight: number;
  viewportWidth: number;
}> =>
  page.evaluate<{
    panelBottom: number;
    panelLeft: number;
    panelRight: number;
    panelTop: number;
    toggleBottom: number;
    toggleLeft: number;
    toggleRight: number;
    toggleTop: number;
    viewportHeight: number;
    viewportWidth: number;
  }>(() => {
    const toggleRect = document.querySelector("[data-outline-toggle]")!.getBoundingClientRect(),
      panelRect = document.querySelector("[data-outline-panel]")!.getBoundingClientRect();
    return {
      panelBottom: panelRect.bottom,
      panelLeft: panelRect.left,
      panelRight: panelRect.right,
      panelTop: panelRect.top,
      toggleBottom: toggleRect.bottom,
      toggleLeft: toggleRect.left,
      toggleRight: toggleRect.right,
      toggleTop: toggleRect.top,
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
    };
  });

const dragToggleTo = async (page: Page, initial: Box, targetX: number): Promise<void> => {
  await page.mouse.move(initial.left + initial.width / 2, initial.top + initial.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetX + initial.width / 2, 300, { steps: 6 });
  await page.mouse.up();
};

const dragPanelToEdge = async (page: Page, edge: "left" | "right"): Promise<void> => {
  const toggle = page.locator("[data-outline-toggle]"),
    panel = page.locator("[data-outline-panel]");
  const rect = await toggle.boundingBox();

  expect(rect).not.toBeNull();
  if (!rect) {
    throw new Error("Outline toggle bounding box was not rendered");
  }
  const initial: Box = { height: rect.height, left: rect.x, top: rect.y, width: rect.width };

  const targetX = edge === "left" ? 8 : 392 - initial.width;
  await dragToggleTo(page, initial, targetX);

  await toggle.click();

  await expect(panel).toBeVisible();

  const bounds = await evaluateOutlineBounds(page);

  expect(bounds.panelLeft).toBeGreaterThanOrEqual(0);
  expect(bounds.panelRight).toBeLessThanOrEqual(bounds.viewportWidth);
  expect(bounds.panelTop).toBeGreaterThanOrEqual(0);
  expect(bounds.panelBottom).toBeLessThanOrEqual(bounds.viewportHeight);
  expect(bounds.panelRight <= bounds.toggleLeft || bounds.panelLeft >= bounds.toggleRight).toBe(
    true,
  );

  await toggle.click();

  await expect(panel).toBeHidden();
};

test("outline stays in the wide viewport margin and tracks active entries in a long list", async ({
  page,
}) => {
  await page.setViewportSize({ height: 900, width: 1600 });
  await page.goto("/posts/first-reading/");

  const outline = page.getByRole("navigation", { name: "文章目录" });

  await expect(outline).toBeVisible();

  const placement = await page.evaluate<{ articleRight: number; widgetLeft: number }>(() => {
    const article = document.querySelector(".article")!.getBoundingClientRect(),
      widget = document.querySelector("[data-outline-widget]")!.getBoundingClientRect();
    return { articleRight: article.right, widgetLeft: widget.left };
  });

  expect(placement.widgetLeft).toBeLessThan(placement.articleRight);
  expect(placement.widgetLeft).toBeLessThan(1600 / 2);

  const activeLink = outline.getByRole("link").last(),
    activeHeading = page.locator(".article-content h2").last();
  await activeLink.evaluate(reorderActiveLinkLast);
  await activeHeading.evaluate(scrollToElement);

  await expect(activeLink).toHaveAttribute("aria-current", "location");

  const scrollState = await page.evaluate<{
    activeVisible: boolean;
    article: number;
    panel: number;
  }>(() => {
    const panel = document.querySelector("[data-outline-panel]")!,
      panelRect = panel.getBoundingClientRect(),
      activeRect = document
        .querySelector('[data-outline-panel] [aria-current="location"]')!
        .getBoundingClientRect();
    return {
      activeVisible: activeRect.top >= panelRect.top && activeRect.bottom <= panelRect.bottom,
      article: window.scrollY,
      panel: panel.scrollTop,
    };
  });

  expect(scrollState.panel).toBeGreaterThan(0);
  expect(scrollState.activeVisible).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollState.article);
  await expect(page.locator("[data-outline-panel]")).toBeVisible();
});

test("outline panel opens away from a toggle dragged to either viewport edge", async ({ page }) => {
  await page.setViewportSize({ height: 700, width: 400 });
  await page.goto("/posts/first-reading/");
  await dragPanelToEdge(page, "left");
  await dragPanelToEdge(page, "right");
});

const performTouchDrag = async (page: Page, start: Box): Promise<void> => {
  await page.evaluate(
    ({ clientX, clientY }: { clientX: number; clientY: number }) => {
      const button = document.querySelector("[data-outline-toggle]");
      if (!button) {
        throw new Error("Outline toggle was not rendered");
      }

      button.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX,
          clientY,
          pointerId: 7,
          pointerType: "touch",
        }),
      );
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: clientX + 80,
          clientY: clientY + 80,
          pointerId: 7,
          pointerType: "touch",
        }),
      );
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          clientX: clientX + 80,
          clientY: clientY + 80,
          pointerId: 7,
          pointerType: "touch",
        }),
      );
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    },
    {
      clientX: start.left + start.width / 2,
      clientY: start.top + start.height / 2,
    },
  );
};

test("outline touch dragging is supported and the panel fits on narrow screens", async ({
  page,
}) => {
  await page.setViewportSize({ height: 640, width: 320 });
  await page.goto("/posts/first-reading/");

  const toggle = page.getByRole("button", { name: "打开文章目录" }),
    rect = await toggle.boundingBox();

  expect(rect).not.toBeNull();
  if (!rect) {
    throw new Error("Outline toggle bounding box was not rendered");
  }
  const start: Box = { height: rect.height, left: rect.x, top: rect.y, width: rect.width };
  await performTouchDrag(page, start);

  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  await toggle.click();

  const outline = page.getByRole("navigation", { name: "文章目录" });

  await expect(outline).toBeVisible();

  const dimensions = await page.evaluate<{
    documentWidth: number;
    panelLeft: number;
    panelRight: number;
    viewportWidth: number;
  }>(() => ({
    documentWidth: document.documentElement.scrollWidth,
    panelLeft: document.querySelector("[data-outline-panel]")?.getBoundingClientRect().left ?? 0,
    panelRight: document.querySelector("[data-outline-panel]")?.getBoundingClientRect().right ?? 0,
    viewportWidth: window.innerWidth,
  }));

  expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  expect(dimensions.panelLeft).toBeGreaterThanOrEqual(0);
  expect(dimensions.panelRight).toBeLessThanOrEqual(dimensions.viewportWidth);
});
