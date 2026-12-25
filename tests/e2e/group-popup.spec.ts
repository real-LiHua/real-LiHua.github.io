import { type Page, expect, test } from "@playwright/test";

interface PopupMockOptions {
  version: string;
  user?: Record<string, unknown>;
  initData?: string;
  colorScheme?: "light" | "dark";
  delayed?: boolean;
  membership?: {
    inGroup: boolean;
    nickname?: string;
    status?: string;
    error?: string;
  };
  membershipError?: { message: string; type?: string };
}
type TelegramCalls = string[];
const launchInitData = (user: Record<string, unknown>): string =>
  new URLSearchParams({
    auth_date: "1700000000",
    hash: "abc",
    user: JSON.stringify(user),
  }).toString();
const install = (): void => undefined;
interface BuildWebAppParams {
  version: string;
  tgUser: Record<string, unknown> | undefined;
  tgInitData: string;
  effectiveColorScheme: string;
  membershipResult: PopupMockOptions["membership"];
  membershipErr: PopupMockOptions["membershipError"] | null;
  calls: TelegramCalls;
}
const buildServerlessCall = (
  membershipResult: PopupMockOptions["membership"],
  membershipErr: PopupMockOptions["membershipError"] | null,
  calls: TelegramCalls,
): Record<string, unknown> => ({
  call: async (
    name: string,
    _input: Record<string, unknown>,
    callback: (err: unknown, result?: unknown) => void,
  ): Promise<void> => {
    calls.push(`serverless:${name}`);
    if (membershipErr) {
      callback(membershipErr);
      return;
    }
    callback(null, membershipResult);
  },
});
const buildWebApp = ({
  calls,
  effectiveColorScheme,
  membershipErr,
  membershipResult,
  tgInitData,
  tgUser,
  version,
}: BuildWebAppParams): Record<string, unknown> => ({
  Serverless: buildServerlessCall(membershipResult, membershipErr, calls),
  colorScheme: effectiveColorScheme,
  expand: (): void => {
    calls.push("expand");
  },
  initData: tgInitData,
  initDataUnsafe: { user: tgUser },
  isExpanded: false,
  isVersionAtLeast: (required: string): boolean =>
    Number(version.split(".")[0]) * 100 + Number(version.split(".")[1] ?? 0) >=
    Number(required.split(".")[0]) * 100 + Number(required.split(".")[1] ?? 0),
  onEvent: (): void => undefined,
  platform: "ios",
  ready: (): void => {
    calls.push("ready");
  },
  setBackgroundColor: (): void => undefined,
  setBottomBarColor: (): void => undefined,
  setHeaderColor: (): void => undefined,
  showPopup: (params: { title?: string; message: string }): void => {
    calls.push(`showPopup:${params.message}`);
  },
  version,
});
interface InstallTelegramMockParams {
  window: Window & typeof globalThis;
  version: string;
  tgUser: Record<string, unknown> | undefined;
  tgInitData: string;
  effectiveColorScheme: string;
  installOnLoad: boolean;
  membershipResult: PopupMockOptions["membership"];
  membershipErr: PopupMockOptions["membershipError"] | null;
}
const installTelegramMock = ({
  window: win,
  version,
  tgUser,
  tgInitData,
  effectiveColorScheme,
  installOnLoad,
  membershipResult,
  membershipErr,
}: InstallTelegramMockParams): void => {
  const calls: TelegramCalls = [];
  const webApp = buildWebApp({
    calls,
    effectiveColorScheme,
    membershipErr,
    membershipResult,
    tgInitData,
    tgUser,
    version,
  });
  Object.defineProperty(win, "Telegram", { value: { WebApp: webApp } });
  Object.defineProperty(win, "__tgCalls", { value: calls });
  if (installOnLoad) {
    win.addEventListener("load", () => {
      win.setTimeout(install, 50);
    });
  } else {
    install();
  }
};
interface InitScriptArgs {
  effectiveColorScheme: string;
  installOnLoad: boolean;
  membershipErr: PopupMockOptions["membershipError"] | null;
  membershipResult: PopupMockOptions["membership"];
  tgInitData: string;
  tgUser: Record<string, unknown> | undefined;
  version: string;
}
const runInstallTelegramMock = (args: InitScriptArgs): void => {
  installTelegramMock({ window, ...args });
};
const buildInitScriptArgs = (options: PopupMockOptions, initData: string): InitScriptArgs => ({
  effectiveColorScheme: options.colorScheme ?? "dark",
  installOnLoad: options.delayed ?? false,
  membershipErr: options.membershipError ?? null,
  membershipResult: options.membership ?? {
    inGroup: true,
    nickname: "Ada Lovelace",
    status: "member",
  },
  tgInitData: initData,
  tgUser: options.user,
  version: options.version,
});
const buildFragment = ({
  colorScheme,
  initData,
  version,
}: {
  version: string;
  colorScheme: string;
  initData: string;
}): URLSearchParams =>
  new URLSearchParams({
    tgWebAppColorScheme: colorScheme,
    tgWebAppData: initData,
    tgWebAppPlatform: "ios",
    tgWebAppThemeParams: JSON.stringify({
      bg_color: "#17212b",
      text_color: "#f5f5f5",
    }),
    tgWebAppVersion: version,
  });
const mockTelegramPopup = async (page: Page, options: PopupMockOptions): Promise<void> => {
  const { version, user, initData = launchInitData(user ?? {}), colorScheme = "dark" } = options;
  await page.route("**/telegram-web-app.js*", async (route) => {
    await route.abort();
  });
  await page.addInitScript(runInstallTelegramMock, buildInitScriptArgs(options, initData));
  const fragment = buildFragment({ colorScheme, initData, version });
  await page.goto(`/lab/group-popup/#${fragment}`);
};
const callsOf = async (page: Page): Promise<TelegramCalls> =>
  page.evaluate(() => {
    const win = window as { __tgCalls?: TelegramCalls };
    return win.__tgCalls ?? [];
  });

test("inside Telegram, a confirmed group member gets the native popup with the resolved nickname", async ({
  page,
}) => {
  await mockTelegramPopup(page, {
    membership: { inGroup: true, nickname: "Ada Lovelace", status: "member" },
    user: { first_name: "Ada", id: 4242, last_name: "Lovelace" },
    version: "8.0",
  });
  await expect
    .poll(async () => callsOf(page), { timeout: 5000 })
    .toContain("serverless:getGroupNickname");
  await expect
    .poll(async () => callsOf(page), { timeout: 5000 })
    .toContain("showPopup:Ada Lovelace");
  await expect(page.locator("[data-nickname-dialog]")).not.toBeVisible();
  await expect(page.locator("[data-status-env]")).toContainText("Telegram");
  await expect(page.locator("[data-status-membership]")).toContainText("是群");
  await expect(page.locator("[data-status-nickname]")).toContainText("Ada Lovelace");
});

test("the membership check runs after the SDK loads late", async ({ page }) => {
  await mockTelegramPopup(page, {
    delayed: true,
    membership: { inGroup: true, nickname: "Ada Lovelace", status: "member" },
    user: { first_name: "Ada", id: 4242, last_name: "Lovelace" },
    version: "8.0",
  });
  await expect
    .poll(async () => callsOf(page), { timeout: 5000 })
    .toContain("showPopup:Ada Lovelace");
  await expect(page.locator("[data-status-nickname]")).toContainText("Ada Lovelace");
});

test("a non-member does not get a popup", async ({ page }) => {
  await mockTelegramPopup(page, {
    membership: { inGroup: false, nickname: "Mallory", status: "left" },
    user: { first_name: "Mallory", id: 9 },
    version: "8.0",
  });
  await expect
    .poll(async () => callsOf(page), { timeout: 5000 })
    .toContain("serverless:getGroupNickname");
  await expect(page.locator("[data-status-membership]")).toContainText("不是群");
  await expect(page.locator("[data-status-path]")).toContainText("未弹窗");
  expect(await callsOf(page)).not.toContainEqual(expect.stringMatching(/^showPopup:/u));
  await expect(page.locator("[data-nickname-dialog]")).not.toBeVisible();
});

test("markup in the nickname is delivered to showPopup verbatim for group members", async ({
  page,
}) => {
  const payload = "<img src=x onerror=window.__pwned=1>";
  await mockTelegramPopup(page, {
    membership: { inGroup: true, nickname: payload, status: "member" },
    user: { first_name: payload, id: 1 },
    version: "8.0",
  });
  await expect.poll(async () => callsOf(page), { timeout: 5000 }).toContain(`showPopup:${payload}`);
  expect(await page.evaluate(() => (window as { __pwned?: boolean }).__pwned)).toBeUndefined();
});

test("in a plain browser no popup is shown and the page explains the limitation", async ({
  page,
}) => {
  await page.goto("/lab/group-popup/");
  const dialog = page.locator("[data-nickname-dialog]");
  await expect(dialog).not.toBeVisible();
  await expect(page.locator("[data-status-env]")).toContainText("浏览器");
  await expect(page.locator("[data-status-membership]")).toContainText("无法检查群成员身份");
  await expect(page.locator("[data-status-path]")).toContainText("未弹窗");
});

test("inside an older client a confirmed member gets the in-page dialog fallback", async ({
  page,
}) => {
  const payload = "<svg onload=window.__pwned=1>";
  await mockTelegramPopup(page, {
    membership: { inGroup: true, nickname: `${payload} Bond`, status: "member" },
    user: { first_name: payload, id: 7, last_name: "Bond" },
    version: "6.0",
  });
  const dialog = page.locator("[data-nickname-dialog]");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("[data-nickname]")).toHaveText(`${payload} Bond`);
  expect(await dialog.locator("svg").count()).toBe(0);
  expect(await page.evaluate(() => (window as { __pwned?: boolean }).__pwned)).toBeUndefined();
  expect(await callsOf(page)).not.toContainEqual(expect.stringMatching(/^showPopup:/u));
  await expect(page.locator("[data-status-path]")).toContainText("对话框");
});

test("the test page is reachable from the navigation and labeled as a test", async ({ page }) => {
  await page.goto("/");
  const navLink = page.getByRole("link", { name: "昵称弹窗测试" });
  await expect(navLink).toBeVisible();
  await navLink.click();
  await page.waitForURL("**/lab/group-popup/**");
  await expect(page.locator("main")).toContainText("测试页面");
  await expect(page.locator("main")).toContainText("-1002025381790");
});
