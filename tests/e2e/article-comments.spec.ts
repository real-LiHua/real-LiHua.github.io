import { type Page, expect, test } from "@playwright/test";

interface CommentItem {
  body: string;
  createdAt: number;
  id: number;
  nickname: string;
  slug: string;
}

interface TelegramWebApp {
  Serverless: {
    call: (name: string, input: unknown, cb: (err: unknown, result?: unknown) => void) => void;
  };
  colorScheme: string;
  expand: () => void;
  initData: string;
  initDataUnsafe: { user: { first_name: string; id: number } };
  isExpanded: boolean;
  isVersionAtLeast: () => boolean;
  onEvent: () => void;
  platform: string;
  ready: () => void;
  setBackgroundColor: () => void;
  setHeaderColor: () => void;
  version: string;
}

const mockedComments: CommentItem[] = [
  {
    body: "<b>hello</b>",
    createdAt: 1_700_000_000,
    id: 1,
    nickname: "<img src=x onerror=1>",
    slug: "/posts/first-reading/",
  },
];

const telegramMockInitScript = (comments: CommentItem[]): void => {
  const calls: string[] = [];
  (window as { __calls?: string[] }).__calls = calls;
  (window as { Telegram?: TelegramWebApp }).Telegram = {
    Serverless: {
      call: (name: string, input: unknown, cb: (err: unknown, result?: unknown) => void): void => {
        calls.push(name);
        if (name === "commentsList") {
          cb(null, {
            items: comments.map((comment) => ({
              ...comment,
              slug: (input as { slug?: string }).slug ?? "",
            })),
          });
        } else {
          cb(new Error("unexpected"));
        }
      },
    },
    colorScheme: "light",
    expand: (): void => undefined,
    initData: "user=%7B%22id%22%3A1%7D&auth_date=1&hash=x",
    initDataUnsafe: { user: { first_name: "Ada", id: 1 } },
    isExpanded: true,
    isVersionAtLeast: (): boolean => true,
    onEvent: (): void => undefined,
    platform: "ios",
    ready: (): void => undefined,
    setBackgroundColor: (): void => undefined,
    setHeaderColor: (): void => undefined,
    version: "8.0",
  };
};

const routeCommentsList = async (page: Page): Promise<void> => {
  await page.route("**/api/commentsList", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        items: mockedComments,
      }),
      contentType: "application/json",
      status: 200,
    });
  });

  await page.addInitScript(telegramMockInitScript, mockedComments);
};

test("article page renders a comment section with GitHub and Telegram blocks", async ({ page }) => {
  await page.goto("/posts/first-reading/");

  const section = page.locator("[data-comments-section]");

  await expect(section).toBeVisible();
  await expect(section.getByRole("heading", { exact: true, name: "评论" })).toBeVisible();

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
  await routeCommentsList(page);

  await page.goto("/posts/first-reading/");
  const telegram = page.locator("[data-telegram-comments]");

  await expect(telegram.locator("[data-comment-body]")).toHaveText("<b>hello</b>");
  await expect(telegram.locator("[data-comment-nickname]")).toHaveText("<img src=x onerror=1>");
  expect(await telegram.locator("img").count()).toBe(0);
  expect(await telegram.locator("b").count()).toBe(0);
});
