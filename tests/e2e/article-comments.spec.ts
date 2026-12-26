import { type Page, type Route, expect, test } from "@playwright/test";

interface CommentItem {
  authorLogin: string;
  body: string;
  createdAt: number;
  id: number;
  slug: string;
  tgUserId: number;
  parentId?: number | null;
}

interface GitHubCommentItem {
  authorLogin: string;
  body: string;
  createdAt: number;
  id: string;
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
        call: (
          name: string,
          input: unknown,
          cb: (err: unknown, result?: unknown) => void,
        ): void => {
          calls.push(name);
          if (name === "githubComments") {
            cb(null, { items: [] });
          } else if (name === "commentsList") {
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

/**
 * Simulates the Telegram WebView: launch params arrive in the fragment on the
 * first page, then the SDK/page keeps them in sessionStorage for in-app
 * navigations (which are full page loads and drop the fragment). Telegram is
 * only exposed when a launch is present, matching the real environment.
 */
const telegramLaunchMockInitScript = (fixture: {
  comments: CommentItem[];
  githubItems?: GitHubCommentItem[];
}): void => {
  const launch = (() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/u, ""));
    if (hash.has("tgWebAppData") || hash.has("tgWebAppPlatform")) {
      return hash;
    }
    const stored = window.sessionStorage.getItem("tg-launch");
    return stored === null ? null : new URLSearchParams(stored);
  })();
  if (launch === null || !launch.has("tgWebAppData")) {
    return;
  }

  let themeParams: Record<string, string> = {};
  try {
    themeParams = JSON.parse(launch.get("tgWebAppThemeParams") ?? "{}") as Record<string, string>;
  } catch {
    themeParams = {};
  }

  const store = fixture.comments.map((comment) => ({ ...comment }));
  const githubItems = (fixture.githubItems ?? []).map((item) => ({ ...item }));

  if (launch !== null) {
    const subset = new URLSearchParams();
    for (const [key, value] of launch) {
      if (key.startsWith("tgWebApp")) {
        subset.set(key, value);
      }
    }
    const payload = subset.toString();
    if (payload !== "") {
      sessionStorage.setItem("tg-launch", payload);
    }
  }
  const calls: string[] = [];
  (window as unknown as { __calls?: string[] }).__calls = calls;
  (window as unknown as { Telegram?: unknown }).Telegram = {
    WebApp: {
      Serverless: {
        call: (
          name: string,
          input: unknown,
          callback: (err: unknown, result?: unknown) => void,
        ): void => {
          calls.push(name);
          if (name === "githubComments") {
            const slug = (input as { slug?: string }).slug ?? "";
            callback(null, { items: githubItems.filter((item) => item.slug === slug) });
            return;
          }
          if (name === "commentsList") {
            const slug = (input as { slug?: string }).slug ?? "";
            callback(null, {
              items: store
                .filter((comment) => comment.slug === slug)
                .map((comment) => ({ ...comment, isOwn: true })),
            });
            return;
          }
          if (name === "commentsAdd") {
            const body = (input as { body?: string }).body ?? "";
            const item = {
              authorLogin: "Test User",
              body,
              createdAt: Math.floor(Date.now() / 1000),
              id: 900 + store.length,
              isOwn: true,
              parentId: (input as { parentId?: number }).parentId ?? null,
              slug: (input as { slug?: string }).slug ?? "",
              tgUserId: 42,
            };
            store.push(item);
            callback(null, { item });
            return;
          }
          callback(new Error("unexpected endpoint"));
        },
      },
      colorScheme: launch.get("tgWebAppColorScheme") === "dark" ? "dark" : "light",
      expand: (): void => undefined,
      initData: launch.get("tgWebAppData") ?? "",
      initDataUnsafe: { user: { first_name: "Test", id: 42, username: "tester" } },
      isExpanded: true,
      isVersionAtLeast: (): boolean => true,
      onEvent: (): void => undefined,
      platform: "ios",
      ready: (): void => undefined,
      setBackgroundColor: (): void => undefined,
      setHeaderColor: (): void => undefined,
      themeParams,
      version: "8.0",
    },
  };
};

const routeEmptyGiscus = (page: Page): Promise<unknown> =>
  page.route("**/giscus.app/api/discussions**", (route) =>
    route.fulfill({
      body: JSON.stringify({ discussion: { comments: [] } }),
      contentType: "application/json",
      status: 200,
    }),
  );

const blockDirectGiscusApi = async (page: Page): Promise<() => number> => {
  let calls = 0;
  await page.route("**/giscus.app/api/discussions**", (route) => {
    calls += 1;
    return route.abort();
  });
  return () => calls;
};

test("Telegram comments survive in-app page navigation without the launch fragment", async ({
  page,
}) => {
  await routeEmptyGiscus(page);
  await page.addInitScript(telegramLaunchMockInitScript, { comments: mockedComments });

  const launch = new URLSearchParams({
    tgWebAppColorScheme: "dark",
    tgWebAppData: "user=%7B%22id%22%3A42%7D&auth_date=1700000000&hash=abc",
    tgWebAppPlatform: "ios",
    tgWebAppThemeParams: JSON.stringify({
      bg_color: "#17212b",
      text_color: "#f5f5f5",
    }),
  });

  await page.goto(`/posts/first-reading/#${launch.toString()}`);
  const telegram = page.locator("[data-telegram-comments]");
  await expect(telegram).toBeVisible();
  await expect(telegram.getByRole("button", { name: "发送评论" })).toBeVisible();
  await expect(telegram.locator("[data-comment-body]")).toHaveText("<b>hello</b>");
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("tg-launch")))
    .toContain("tgWebAppData");

  // In-app navigation is a full page load and drops the launch fragment.
  await page.goto("/posts/first-reading/");
  await expect(telegram).toBeVisible();
  await expect(telegram.getByRole("button", { name: "发送评论" })).toBeVisible();
  await expect(telegram.locator("[data-comment-body]")).toHaveText("<b>hello</b>");

  // The write path still works after the navigation.
  await telegram.locator("textarea[name=body]").fill("after navigation");
  await telegram.getByRole("button", { exact: true, name: "发送评论" }).click();
  await expect(telegram.locator("[data-telegram-comments-list]")).toContainText("after navigation");
});

test("Mini App merges GitHub comments fetched through the Serverless endpoint", async ({
  page,
}) => {
  const directGiscusCalls = await blockDirectGiscusApi(page);
  await page.addInitScript(telegramLaunchMockInitScript, {
    comments: mockedComments,
    githubItems: [
      {
        authorLogin: "octocat",
        body: "from GitHub",
        createdAt: 1_699_999_900,
        id: "IC_kwDO",
        slug: "/posts/first-reading/",
      },
    ],
  });

  const launch = new URLSearchParams({
    tgWebAppData: "user=%7B%22id%22%3A42%7D&auth_date=1700000000&hash=abc",
    tgWebAppPlatform: "ios",
  });
  await page.goto(`/posts/first-reading/#${launch.toString()}`);

  const telegram = page.locator("[data-telegram-comments]");
  await expect(telegram).toBeVisible();
  await expect(telegram.locator("[data-comment-body]")).toHaveText(["from GitHub", "<b>hello</b>"]);
  await expect(telegram.locator(".comment-source")).toHaveText([" · GitHub", " · Telegram"]);
  await expect(telegram.locator("[data-telegram-comments-status]")).not.toContainText("加载失败");

  const calls = await page.evaluate(() => (window as { __calls?: string[] }).__calls ?? []);
  expect(calls).toContain("githubComments");
  expect(calls).toContain("commentsList");
  expect(directGiscusCalls()).toBe(0);
});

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
  // View to make sure the iframe is in the viewport.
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
  const calls = await page.evaluate(() => (window as { __calls?: string[] }).__calls ?? []);
  expect(calls).toContain("commentsDelete");
});

test("Telegram comment edit flow calls commentsEdit endpoint", async ({ page }) => {
  await routeCommentsList(page);
  await page.goto("/posts/first-reading/");

  const telegram = page.locator("[data-telegram-comments]");
  await expect(telegram).toBeVisible();

  const editBtn = telegram.getByRole("button", { name: "编辑", exact: true });
  await expect(editBtn).toBeVisible();

  // 点击编辑：出现 textarea
  await editBtn.click();
  const textarea = telegram.locator("textarea[data-edit-body]");
  await expect(textarea).toBeVisible();
  await expect(
    telegram.getByRole("button", { name: "编辑", exact: true }),
  ).toHaveCount(0);

  // 修改内容并保存
  await textarea.fill("updated body");
  await telegram.getByRole("button", { name: "保存" }).click();

  // 验证 commentsEdit 端点被调用
  const calls = await page.evaluate(() => (window as { __calls?: string[] }).__calls ?? []);
  expect(calls).toContain("commentsEdit");

  // 验证编辑模式已关闭（textarea 消失）
  await expect(telegram.locator("textarea[data-edit-body]")).toHaveCount(0);
});

test("replying to a comment does not reload the page", async ({ page }) => {
  await page.addInitScript(telegramLaunchMockInitScript, {
    comments: [
      {
        authorLogin: "Root",
        body: "root comment",
        createdAt: 1_700_000_000,
        id: 1,
        slug: "/posts/first-reading/",
        tgUserId: 7,
      },
    ],
  });

  const navigations: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) {
      navigations.push(frame.url());
    }
  });

  const launch = new URLSearchParams({
    tgWebAppData: "user=%7B%22id%22%3A42%7D&auth_date=1700000000&hash=abc",
    tgWebAppPlatform: "ios",
  });
  await page.goto(`/posts/first-reading/#${launch.toString()}`);

  const telegram = page.locator("[data-telegram-comments]");
  await expect(telegram.locator("[data-comment-body]")).toHaveText("root comment");

  await telegram.locator('li[data-comment-id="1"] [data-action="reply"]').click();
  const replyForm = telegram.locator('li[data-comment-id="1"] [data-reply-form]');
  await expect(replyForm.locator("textarea")).toBeVisible();
  await replyForm.locator("textarea").fill("this is a reply");
  await replyForm.getByRole("button", { name: "发送回复" }).click();

  await expect(
    telegram.locator('[data-comment-body][data-body="this is a reply"]'),
  ).toBeVisible();
  await expect.poll(() => navigations.length).toBe(1);

  const calls = await page.evaluate(() => (window as { __calls?: string[] }).__calls ?? []);
  expect(calls).toContain("commentsAdd");
  // 原生表单提交会把 reply-body 拼到 URL 并整页加载；修复后不应出现。
  await expect(page).not.toHaveURL(/reply-body=/);
});

test("telegram replies are nested under their parent", async ({ page }) => {
  await page.addInitScript(telegramLaunchMockInitScript, {
    comments: [
      {
        authorLogin: "Root",
        body: "root comment",
        createdAt: 1_700_000_000,
        id: 1,
        slug: "/posts/first-reading/",
        tgUserId: 7,
      },
      {
        authorLogin: "Reply",
        body: "nested reply",
        createdAt: 1_700_000_100,
        id: 2,
        slug: "/posts/first-reading/",
        tgUserId: 8,
        parentId: 1,
      },
      {
        authorLogin: "Grand",
        body: "grand reply",
        createdAt: 1_700_000_200,
        id: 3,
        slug: "/posts/first-reading/",
        tgUserId: 9,
        parentId: 2,
      },
    ],
  });

  const launch = new URLSearchParams({
    tgWebAppData: "user=%7B%22id%22%3A42%7D&auth_date=1700000000&hash=abc",
    tgWebAppPlatform: "ios",
  });
  await page.goto(`/posts/first-reading/#${launch.toString()}`);

  const telegram = page.locator("[data-telegram-comments]");
  await expect(telegram.locator("[data-comment-body]")).toHaveText([
    "root comment",
    "nested reply",
    "grand reply",
  ]);

  // 回复应挂在父评论的 replies 列表中，而不是一级评论。
  await expect(
    telegram.locator('li[data-comment-id="1"] [data-replies] li[data-comment-id="2"]'),
  ).toBeVisible();
  await expect(
    telegram.locator('li[data-comment-id="2"] [data-replies] li[data-comment-id="3"]'),
  ).toBeVisible();
  await expect(
    telegram.locator("[data-telegram-comments-list] > li[data-comment-id='2']"),
  ).toHaveCount(0);
  await expect(
    telegram.locator("[data-telegram-comments-list] > li[data-comment-id='3']"),
  ).toHaveCount(0);
});
