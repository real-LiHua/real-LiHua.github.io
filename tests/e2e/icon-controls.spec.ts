import { expect, test } from "@playwright/test";

const icon = ".nf-icon";

test("reader controls expose decorative Nerd Font icons with accessible names", async ({
  page,
}) => {
  await page.goto("/posts/first-reading/");

  const navigation = page.getByRole("navigation", { name: "主导航" });
  await Promise.all(
    ["首页", "文章", "标签", "浏览文章系列", "订阅 RSS"].map(async (name) => {
      const link = navigation.getByRole("link", { exact: true, name });

      return Promise.all([
        expect(link.locator(icon)).toHaveCount(1),
        expect(link.locator(icon)).toHaveAttribute("aria-hidden", "true"),
      ]);
    }),
  );
  await Promise.all(
    ["搜索", "切换到深色模式"].map(async (name) => {
      const button = navigation.getByRole("button", { name });

      return expect(button.locator(icon).first()).toHaveAttribute("aria-hidden", "true");
    }),
  );

  const searchButton = navigation.getByRole("button", { name: "搜索" });
  await searchButton.click();
  const dialog = page.getByRole("dialog", { name: "站内查找" });

  await expect(dialog.getByRole("button", { name: "搜索" }).locator(icon)).toHaveCount(1);

  await page.keyboard.press("Escape");

  await expect(page.getByRole("button", { name: "关闭文章目录" }).locator(icon)).toHaveCount(1);
  await expect(page.locator(".code-copy").first().locator(icon)).toHaveCount(1);
  await expect(page.locator(".heading-copy").first().locator(icon)).toHaveCount(1);
  await expect(page.locator(".archive-lookup").first().locator(icon)).toHaveCount(1);
  await expect(
    page.getByRole("link", { name: /上一篇.*关于慢慢整理的笔记/u }).locator(icon),
  ).toHaveCount(1);
});

test("secondary links use icons without losing their names", async ({ page }) => {
  await page.goto("/tags/reading/");

  await expect(page.getByRole("link", { name: "文章索引" }).locator(icon)).toHaveCount(1);

  await page.goto("/this-page-does-not-exist/");

  await expect(page.getByRole("link", { name: "返回首页" }).locator(icon)).toHaveCount(1);
});
