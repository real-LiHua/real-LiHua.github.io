import { type Page, type Route, expect, test } from "@playwright/test";

interface CommentItem {
  authorLogin: string;
  body: string;
  createdAt: number;
  id: number;
  slug: string;
  tgUserId: number;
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
    authorLogin: "<img src=x onerror=1>",
    body: "<b>hello</b>",
    createdAt: 1_700_000_000,
    id: 1,
    slug: "/posts/first-reading/",
    tgUserId: 1,
  },
];

const telegramMockInitScript = (comments: CommentItem[]): void => {
  const calls: string[] = [];
  (window as { __calls?: string[] }).__calls = calls;
  (window as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram = {
    WebApp: {
      Serverless: {
        call: (name: string, input: unknown, cb: (err: unknown, result?: unknown) => void): void => {
          calls.push(name);
          if (name === "commentsList") {
            cb(null, {
              items: comments.map((comment) => ({
                ...comment,
                isOwn: true,
                slug: (input as { slug?: string }).slug ?? "",
              })),
            });
          } else if (name === "commentsDelete") {
            cb(null, { ok: true });
          } else if (name === "commentsEdit") {
            const editId = (input as { id?: number }).id;
            const editBody = (input as { body?: string }).body ?? "";
            const target = comments.find((c) => c.id === editId);
            cb(null, {
              item: target ? { ...target, body: editBody } : undefined,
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
    },
  };
};

const routeCommentsList = async (page: Page): Promise<void> => {
  await page.route("**/api/commentsList", async (route: Route) => {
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

  // In a regular browser the Telegram block is not rendered (Mini App only).
  const telegram = section.locator("[data-telegram-comments]");
  await expect(telegram).toHaveAttribute("hidden");
  await expect(telegram).not.toBeVisible();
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

test("Telegram comment block is hidden outside Mini App", async ({ page }) => {
  await page.goto("/posts/first-reading/");

  const telegram = page.locator("[data-telegram-comments]");

  await expect(telegram).toHaveAttribute("hidden");
  await expect(telegram.getByText("Telegram 评论仅在 Telegram 小程序中可用")).toHaveCount(0);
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

test("giscus comment input box is visible in a regular browser", async ({ page }) => {
  await page.goto("/posts/first-reading/");

  const giscusRoot = page.locator("[data-giscus-root]");
  await expect(giscusRoot).toHaveCount(1);

  // Giscus lazy-loads its iframe. The island hydrates on load; scroll into
  // view to make sure the iframe is in the viewport.
  await giscusRoot.scrollIntoViewIfNeeded();
  const iframe = page.locator("iframe[src*='giscus.app']");
  await expect(iframe).toBeVisible({ timeout: 15_000 });

  const frame = iframe.contentFrame();
  expect(frame).not.toBeNull();
  const commentBox = frame!.locator('textarea, [contenteditable="true"]');
  await expect(commentBox.first()).toBeVisible({ timeout: 15_000 });
});

test("Telegram comment delete flow calls commentsDelete endpoint", async ({ page }) => {
  await routeCommentsList(page);
  await page.goto("/posts/first-reading/");

  const telegram = page.locator("[data-telegram-comments]");
  await expect(telegram).toBeVisible();

  const deleteBtn = telegram.getByRole("button", { name: "删除" });
  await expect(deleteBtn).toBeVisible();

  // 第一次点击：进入确认状态
  await deleteBtn.click();
  await expect(telegram.getByRole("button", { name: "确认删除？" })).toBeVisible();

  // 第二次点击：执行删除
  await telegram.getByRole("button", { name: "确认删除？" }).click();

  // 验证 commentsDelete 端点被调用
  const calls = await page.evaluate(
    () => (window as { __calls?: string[] }).__calls ?? [],
  );
  expect(calls).toContain("commentsDelete");
});

test("Telegram comment edit flow calls commentsEdit endpoint", async ({ page }) => {
  await routeCommentsList(page);
  await page.goto("/posts/first-reading/");

  const telegram = page.locator("[data-telegram-comments]");
  await expect(telegram).toBeVisible();

  const editBtn = telegram.getByRole("button", { name: "编辑" });
  await expect(editBtn).toBeVisible();

  // 点击编辑：出现 textarea
  await editBtn.click();
  const textarea = telegram.locator("textarea[data-edit-body]");
  await expect(textarea).toBeVisible();
  await expect(telegram.getByRole("button", { name: "编辑" })).toHaveCount(0);

  // 修改内容并保存
  await textarea.fill("updated body");
  await telegram.getByRole("button", { name: "保存" }).click();

  // 验证 commentsEdit 端点被调用
  const calls = await page.evaluate(
    () => (window as { __calls?: string[] }).__calls ?? [],
  );
  expect(calls).toContain("commentsEdit");

  // 验证编辑模式已关闭（textarea 消失）
  await expect(telegram.locator("textarea[data-edit-body]")).toHaveCount(0);
});
