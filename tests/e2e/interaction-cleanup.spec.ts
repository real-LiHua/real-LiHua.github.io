import { expect, test, type Page } from "@playwright/test";

const dragWithoutClick = async (page: Page, pointerId: number, cancelByBlur: boolean) => {
  const toggle = page.locator("[data-outline-toggle]");
  const box = await toggle.boundingBox();
  expect(box).not.toBeNull();
  await page.evaluate(
    ({ x, y, pointerId, cancelByBlur }) => {
      const button = document.querySelector("[data-outline-toggle]");
      if (!button) {
        throw new Error("Outline toggle was not rendered");
      }
      button.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: x,
          clientY: y,
          pointerId,
          pointerType: "mouse",
        }),
      );
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: x + 40,
          clientY: y + 40,
          pointerId,
          pointerType: "mouse",
        }),
      );
      if (cancelByBlur) {
        window.dispatchEvent(new Event("blur"));
      }
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          clientX: x + 40,
          clientY: y + 40,
          pointerId,
          pointerType: "mouse",
        }),
      );
    },
    { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2, pointerId, cancelByBlur },
  );
  return toggle;
};

test("Escape closes the outline and returns focus to the toggle", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 700 });
  await page.goto("/posts/first-reading/");

  const toggle = page.locator("[data-outline-toggle]");
  const outline = page.getByRole("navigation", { name: "文章目录" });
  await toggle.click();
  await expect(outline).toBeVisible();

  await outline.getByRole("link").first().focus();
  await page.keyboard.press("Escape");

  await expect(outline).toBeHidden();
  await expect(toggle).toBeFocused();
});

test("a drag ending without a click does not suppress the next toggle click", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 700 });
  await page.goto("/posts/first-reading/");

  const toggle = await dragWithoutClick(page, 11, false);
  await toggle.focus();
  await page.keyboard.press("Enter");

  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).not.toHaveAttribute("data-dragging", "true");
});

test("window blur clears drag state before the pointer ends", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 700 });
  await page.goto("/posts/first-reading/");

  const toggle = await dragWithoutClick(page, 12, true);
  await toggle.focus();
  await page.keyboard.press("Enter");

  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).not.toHaveAttribute("data-dragging", "true");
});

test("fallback dialog ignores an outside press cancelled by the pointer", async ({ page }) => {
  await page.addInitScript(() => {
    // Force the legacy fallback path; Chromium implements native closedby.
    Reflect.deleteProperty(HTMLDialogElement.prototype, "closedBy");
  });
  await page.goto("/posts/");
  await page.getByRole("button", { name: "搜索" }).click();
  const dialog = page.getByRole("dialog", { name: "站内查找" });
  await expect(dialog).toBeVisible();

  const stillOpen = await page.evaluate(() => {
    const element = document.querySelector<HTMLDialogElement>("[data-search-dialog]");
    if (!element) {
      throw new Error("Search dialog was not rendered");
    }
    const rect = element.getBoundingClientRect();
    const outside = {
      bubbles: true,
      pointerId: 3,
      clientX: rect.left - 10,
      clientY: rect.top - 10,
    };
    element.dispatchEvent(new PointerEvent("pointerdown", outside));
    element.dispatchEvent(new PointerEvent("pointercancel", outside));
    element.dispatchEvent(new PointerEvent("pointerup", outside));
    return element.open;
  });

  expect(stillOpen).toBe(true);
});
