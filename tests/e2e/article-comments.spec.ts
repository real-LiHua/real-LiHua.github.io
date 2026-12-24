import { expect, test } from "@playwright/test";

test("article page renders a comment section with GitHub and Telegram blocks", async ({ page }) => {
  await page.goto("/posts/first-reading/");

  const section = page.locator("[data-comments-section]");
  await expect(section).toBeVisible();
  await expect(section.getByRole("heading", { name: "评论", exact: true })).toBeVisible();

  const giscus = section.locator("[data-giscus-comments]");
  await expect(giscus).toBeVisible();
  await expect(giscus).toContainText("GitHub 讨论");

  const telegram = section.locator("[data-telegram-comments]");
  await expect(telegram).toBeVisible();
  await expect(telegram).toContainText("Telegram 评论");
});

test("giscus block is configured for this repository and pathname mapping", async ({ page }) => {
  await page.goto("/posts/first-reading/");

  const giscus = page.locator("[data-giscus-root]");
  await expect(giscus).toHaveAttribute("data-repo", "real-LiHua/real-LiHua.github.io");
  await expect(giscus).toHaveAttribute("data-repo-id", "R_kgDOMAtlqQ");
  await expect(giscus).toHaveAttribute("data-category", "Announcements");
  await expect(giscus).toHaveAttribute("data-category-id", "DIC_kwDOMAtlqc4DOJzR");
  await expect(giscus).toHaveAttribute("data-mapping", "pathname");
  await expect(giscus).toHaveAttribute("data-strict", "1");
  await expect(giscus).toHaveAttribute("data-lang", "zh-CN");
});

test("Telegram comment block shows unavailable message outside Mini App", async ({ page }) => {
  await page.goto("/posts/first-reading/");

  const telegram = page.locator("[data-telegram-comments]");
  await expect(telegram.getByText("Telegram 评论仅在 Telegram 小程序中可用")).toBeVisible();
  await expect(telegram.getByRole("button", { name: "发送评论" })).toHaveCount(0);
});

test("Telegram comment markup renders as text", async ({ page }) => {
  await page.route("**/api/commentsList", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          {
            id: 1,
            slug: "/posts/first-reading/",
            nickname: "<img src=x onerror=1>",
            body: "<b>hello</b>",
            createdAt: 1700000000,
          },
        ],
      }),
    });
  });

  await page.addInitScript(() => {
    const calls: string[] = [];
    (window as unknown as { __calls: string[] }).__calls = calls;
    (window as unknown as { Telegram: unknown }).Telegram = {
      WebApp: {
        platform: "ios",
        version: "8.0",
        initData: "user=%7B%22id%22%3A1%7D&auth_date=1&hash=x",
        initDataUnsafe: { user: { id: 1, first_name: "Ada" } },
        colorScheme: "light",
        isExpanded: true,
        ready: () => {},
        expand: () => {},
        setHeaderColor: () => {},
        setBackgroundColor: () => {},
        isVersionAtLeast: () => true,
        onEvent: () => {},
        Serverless: {
          call: (name: string, input: unknown, cb: (err: unknown, result?: unknown) => void) => {
            calls.push(name);
            if (name === "commentsList") {
              cb(null, {
                items: [
                  {
                    id: 1,
                    slug: String((input as { slug: string }).slug),
                    nickname: "<img src=x onerror=1>",
                    body: "<b>hello</b>",
                    createdAt: 1700000000,
                  },
                ],
              });
            } else {
              cb(new Error("unexpected"));
            }
          },
        },
      },
    };
  });

  await page.goto("/posts/first-reading/");
  const telegram = page.locator("[data-telegram-comments]");
  await expect(telegram.locator("[data-comment-body]")).toHaveText("<b>hello</b>");
  await expect(telegram.locator("[data-comment-nickname]")).toHaveText("<img src=x onerror=1>");
  expect(await telegram.locator("img").count()).toBe(0);
  expect(await telegram.locator("b").count()).toBe(0);
});
