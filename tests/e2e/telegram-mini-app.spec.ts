import { type Page, expect, test } from "@playwright/test";

interface TelegramMockOptions {
  colorScheme: "light" | "dark";
  platform?: string;
  version?: string;
  initData?: string;
  themeParams?: Record<string, string>;
  installMock?: boolean;
}

interface TelegramBootstrapArgs {
  colorScheme: "light" | "dark";
  initData: string;
  platform: string;
  themeParams: Record<string, string>;
  version: string;
}

const darkThemeParams: Record<string, string> = {
  accent_text_color: "#6ab3f3",
  bg_color: "#17212b",
  button_color: "#5288c1",
  button_text_color: "#ffffff",
  destructive_text_color: "#ef5b5b",
  hint_color: "#8a9bab",
  link_color: "#6ab3f3",
  secondary_bg_color: "#232e3c",
  section_bg_color: "#222c3a",
  section_separator_color: "#0f1720",
  text_color: "#f5f5f5",
};
const lightThemeParams: Record<string, string> = {
  accent_text_color: "#2481cc",
  bg_color: "#ffffff",
  button_color: "#2481cc",
  button_text_color: "#ffffff",
  destructive_text_color: "#e53935",
  hint_color: "#707579",
  link_color: "#2481cc",
  secondary_bg_color: "#f4f4f5",
  section_bg_color: "#ffffff",
  section_separator_color: "#e7e8eb",
  text_color: "#000000",
};
const paramsFor = (colorScheme: "light" | "dark"): Record<string, string> =>
  colorScheme === "dark" ? darkThemeParams : lightThemeParams;
const toCssVariables = (params: Record<string, string>): string[] =>
  Object.entries(params).map(([key, value]) => `--tg-theme-${key.replaceAll("_", "-")}: ${value}`);
const getTgCalls = async (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __tgCalls?: string[] }).__tgCalls ?? []);
const getTgSetScheme = async (
  page: Page,
): Promise<(scheme: "light" | "dark", params?: Record<string, string>) => void> =>
  page.evaluate(() => {
    const windowObj = window as unknown as {
      __tgSetScheme?: (scheme: "light" | "dark", params?: Record<string, string>) => void;
    };
    return windowObj.__tgSetScheme ?? ((): void => undefined);
  });

const buildWebApp = (
  args: TelegramBootstrapArgs,
  calls: string[],
  handlers: Record<string, () => void>,
): Record<string, unknown> => {
  const { colorScheme, initData, platform, themeParams, version } = args;
  const storedRaw = sessionStorage.getItem("tg-launch"),
    stored = storedRaw === null ? null : new URLSearchParams(storedRaw),
    storedScheme = stored?.get("tgWebAppColorScheme"),
    bootedScheme = storedScheme === null || storedScheme === "" ? colorScheme : storedScheme;
  let bootedParams = themeParams;
  const storedParams = stored?.get("tgWebAppThemeParams") ?? "";
  if (storedParams !== "") {
    bootedParams = JSON.parse(storedParams) as Record<string, string>;
  }
  return {
    colorScheme: bootedScheme,
    expand: (): void => {
      calls.push("expand");
    },
    initData,
    isExpanded: false,
    isVersionAtLeast: (required: string): boolean =>
      Number(version.split(".")[0]) * 100 + Number(version.split(".")[1] ?? 0) >=
      Number(required.split(".")[0]) * 100 + Number(required.split(".")[1] ?? 0),
    onEvent: (event: string, handler: () => void): void => {
      handlers[event] = handler;
    },
    platform,
    ready: (): void => {
      calls.push("ready");
    },
    setBackgroundColor: (color: string): void => {
      calls.push(`setBackgroundColor:${color}`);
    },
    setBottomBarColor: (color: string): void => {
      calls.push(`setBottomBarColor:${color}`);
    },
    setHeaderColor: (color: string): void => {
      calls.push(`setHeaderColor:${color}`);
    },
    themeParams: { ...bootedParams },
    version,
  };
};
const installTelegramMock = (
  window: Window & typeof globalThis,
  args: TelegramBootstrapArgs,
): void => {
  const calls: string[] = [];
  const handlers: Record<string, () => void> = {};
  const webApp = buildWebApp(args, calls, handlers);
  Object.defineProperty(window, "Telegram", { value: { WebApp: webApp } });
  Object.defineProperty(window, "__tgCalls", { value: calls });
  Object.defineProperty(window, "__tgSetScheme", {
    value: (
      next: "light" | "dark",
      nextParams: Record<string, string> = args.themeParams,
    ): void => {
      webApp.colorScheme = next;
      webApp.themeParams = { ...nextParams };
      const { themeChanged } = handlers;
      if (typeof themeChanged === "function") {
        themeChanged();
      }
    },
  });
};
const mockTelegram = async (
  page: Page,
  options: TelegramMockOptions,
): Promise<{ applyThemeParams: (params: Record<string, string>) => Promise<void> }> => {
  const {
    colorScheme,
    platform = "ios",
    version = "8.0",
    initData = "user=%7B%22id%22%3A123%7D&auth_date=1700000000&hash=abc",
    themeParams = paramsFor(colorScheme),
    installMock = true,
  } = options;

  await page.route("**/telegram-web-app.js*", async (route) => {
    await route.abort();
  });
  if (installMock) {
    await page.addInitScript(
      (args: TelegramBootstrapArgs): void => {
        installTelegramMock(window, args);
      },
      { colorScheme, initData, platform, themeParams, version },
    );
  }

  const fragment = new URLSearchParams({
    tgWebAppColorScheme: colorScheme,
    tgWebAppData: initData,
    tgWebAppPlatform: platform,
    tgWebAppThemeParams: JSON.stringify(themeParams),
    tgWebAppVersion: version,
  });
  await page.goto(`/#${fragment}`);

  const applyThemeParams = async (params: Record<string, string>): Promise<void> => {
    await page.addStyleTag({
      content: `:root { ${toCssVariables(params)
        .map((declaration) => `${declaration} !important`)
        .join("; ")} }`,
    });
  };

  return { applyThemeParams };
};

test("bootstrap inside Telegram calls ready/expand and marks <html> with telegram", async ({
  page,
}) => {
  await mockTelegram(page, { colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/telegram/u);
  const calls = await getTgCalls(page);
  expect(calls).toContain("ready");
  expect(calls).toContain("expand");
});

test("browser without a Telegram launch keeps the regular appearance", async ({ page }) => {
  await page.route("**/telegram-web-app.js*", async (route) => {
    await route.abort();
  });
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveClass(/telegram/u);
  await expect(page.locator("[data-theme-toggle]")).toBeVisible();
});

test("Telegram launches load the SDK from the build-time local asset", async ({
  page,
  baseURL,
}) => {
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith("https://telegram.org/js/")) {
      externalRequests.push(request.url());
    }
  });
  const sdkResponse = page.waitForResponse((response) =>
    response.url().endsWith("/telegram-web-app.js"),
  );
  const fragment = new URLSearchParams({
    tgWebAppData: "user=%7B%22id%22%3A123%7D&auth_date=1700000000&hash=abc",
    tgWebAppPlatform: "ios",
  });
  await page.goto(`/#${fragment}`);
  const response = await sdkResponse;
  expect(response.status()).toBe(200);
  expect(new URL(response.url()).origin).toBe(new URL(baseURL ?? "http://localhost:4322").origin);
  expect(externalRequests).toEqual([]);
});

test("inside Telegram, client dark palette is forced and the theme toggle is hidden", async ({
  page,
}) => {
  await mockTelegram(page, { colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/u);
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(23, 33, 43)");
  await expect(page.locator("[data-theme-toggle]")).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("reader-theme"))).toBeNull();
});

test("inside Telegram, client light palette is forced", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await mockTelegram(page, { colorScheme: "light" });
  await expect(page.locator("html")).not.toHaveClass(/dark/u);
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "light");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator("[data-theme-toggle]")).toBeHidden();
});

test("Telegram launch with the SDK unreachable still forces client colors", async ({ page }) => {
  await mockTelegram(page, { colorScheme: "dark", installMock: false });
  await expect(page.locator("html")).toHaveClass(/telegram/u);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(23, 33, 43)");
  await expect(page.locator("[data-theme-toggle]")).toBeHidden();
});

test("themeChanged re-applies the client scheme without a reload", async ({ page }) => {
  const { applyThemeParams } = await mockTelegram(page, { colorScheme: "dark" });
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(23, 33, 43)");
  await applyThemeParams(lightThemeParams);
  const setScheme = await getTgSetScheme(page);
  setScheme("light");
  await expect(page.locator("html")).not.toHaveClass(/dark/u);
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "light");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test("client palette follows the client across in-app page navigations", async ({ page }) => {
  await mockTelegram(page, { colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/telegram/u);
  await page.getByRole("link", { exact: true, name: "文章" }).click();
  await page.waitForURL("**/posts/**");
  await expect(page.locator("html")).toHaveClass(/telegram/u);
  await expect(page.locator("html")).toHaveClass(/dark/u);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(23, 33, 43)");
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute("content", "dark");
  await expect(page.locator("[data-theme-toggle]")).toBeHidden();
  const calls = await getTgCalls(page);
  expect(calls).toContain("ready");
  expect(calls).toContain("expand");
});

test("a theme change persists across in-app page navigations", async ({ page }) => {
  await mockTelegram(page, { colorScheme: "dark" });
  await page.evaluate((payload: Record<string, string>) => {
    (
      window as unknown as {
        __tgSetScheme: (scheme: "light" | "dark", params: Record<string, string>) => void;
      }
    ).__tgSetScheme("light", payload);
  }, lightThemeParams);
  await page.getByRole("link", { exact: true, name: "文章" }).click();
  await page.waitForURL("**/posts/**");
  await expect(page.locator("html")).not.toHaveClass(/dark/u);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
});

test("chrome colors use Telegram keywords, bottom bar gated on Bot API 7.10", async ({ page }) => {
  await mockTelegram(page, { colorScheme: "dark", version: "8.0" });
  const calls = await getTgCalls(page);
  expect(calls).toContain("setHeaderColor:bg_color");
  expect(calls).toContain("setBackgroundColor:bg_color");
  expect(calls).toContain("setBottomBarColor:bottom_bar_bg_color");
});

test("older clients skip the bottom bar call without errors", async ({ page }) => {
  await mockTelegram(page, { colorScheme: "light", version: "6.9" });
  const calls = await getTgCalls(page);
  expect(calls).toContain("setHeaderColor:bg_color");
  expect(calls).toContain("setBackgroundColor:bg_color");
  expect(calls.some((entry) => entry.startsWith("setBottomBarColor"))).toBe(false);
});
