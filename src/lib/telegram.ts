/**
 * Telegram Mini App bootstrap. A regular browser never carries a real launch, so every entry point
 * degrades to a no-op outside Telegram.
 */

export interface TelegramWebApp {
  initDataUnsafe?: {
    start_param?: string;
    user?: { id?: number; first_name?: string; last_name?: string; username?: string };
  };
  platform: string;
  version: string;
  initData: string;
  colorScheme: "light" | "dark";
  themeParams?: Record<string, string>;
  isExpanded: boolean;
  ready: () => void;
  expand: () => void;
  setHeaderColor: (color: string) => void;
  setBackgroundColor: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  isVersionAtLeast: (required: string) => boolean;
  onEvent: (event: string, handler: () => void) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const isTelegramWebApp = (value: unknown): value is TelegramWebApp =>
  isRecord(value) &&
  typeof value.platform === "string" &&
  typeof value.version === "string" &&
  typeof value.initData === "string";

const getWindowTelegram = (): Record<string, unknown> | null => {
  const rawWindow: unknown = window;
  if (!isRecord(rawWindow)) {
    return null;
  }
  const telegram = rawWindow.Telegram;
  return isRecord(telegram) ? telegram : null;
};

const readWebApp = (): TelegramWebApp | null => {
  const telegram = getWindowTelegram();
  if (!telegram) {
    return null;
  }
  const webApp = telegram.WebApp;
  if (!isTelegramWebApp(webApp)) {
    return null;
  }
  // The SDK defines WebApp even in a plain browser (platform "unknown", empty
  // InitData); only a real launch may flip the page into Telegram mode.
  if (webApp.platform === "unknown" && !webApp.initData) {
    return null;
  }
  return webApp;
};

export const getTelegram = (): TelegramWebApp | null => {
  try {
    return readWebApp();
  } catch {
    return null;
  }
};

export const isTelegram = (): boolean => getTelegram() !== null;

const applyScheme = (tg: TelegramWebApp): void => {
  const dark = tg.colorScheme === "dark";
  document.documentElement.classList.toggle("dark", dark);
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = dark ? "dark" : "light";
  }
};

let initialized = false;

const TGLAUNCH_KEY = "tg-launch";

const serializeLaunch = (tg: TelegramWebApp): string => {
  const stored = new URLSearchParams(sessionStorage.getItem(TGLAUNCH_KEY) ?? "");
  stored.set("tgWebAppColorScheme", tg.colorScheme);
  if (tg.platform && tg.platform !== "unknown") {
    stored.set("tgWebAppPlatform", tg.platform);
  }
  if (tg.initData) {
    stored.set("tgWebAppData", tg.initData);
  }
  if (tg.themeParams && typeof tg.themeParams === "object") {
    stored.set("tgWebAppThemeParams", JSON.stringify(tg.themeParams));
  }
  return stored.toString();
};

const persistLaunch = (tg: TelegramWebApp): void => {
  try {
    const payload = serializeLaunch(tg);
    if (payload.includes("tgWebAppPlatform") || payload.includes("tgWebAppData")) {
      sessionStorage.setItem(TGLAUNCH_KEY, payload);
    }
  } catch {
    // Storage unavailable (private mode, quota) — page works with in-memory state only.
  }
};

const launchChrome = (tg: TelegramWebApp): void => {
  try {
    tg.ready();
    if (!tg.isExpanded) {
      tg.expand();
    }
  } catch {
    // A client-side SDK error must not break the reader.
  }
};

const syncChrome = (tg: TelegramWebApp): void => {
  try {
    tg.setHeaderColor("bg_color");
  } catch {
    // Older clients may not know the keyword; header just stays default.
  }
  try {
    tg.setBackgroundColor("bg_color");
  } catch {
    // Same degradation path as the header.
  }
  if (tg.isVersionAtLeast("7.10")) {
    try {
      tg.setBottomBarColor?.("bottom_bar_bg_color");
    } catch {
      // Bottom bar color is optional chrome.
    }
  }
};

const handleThemeChanged = (tg: TelegramWebApp): void => {
  applyScheme(tg);
  syncChrome(tg);
  persistLaunch(tg);
};

function initChrome(tg: TelegramWebApp): void {
  launchChrome(tg);
  applyScheme(tg);
  syncChrome(tg);
  persistLaunch(tg);
}

const START_PARAM_KEY = "tg-start-param-handled";

export const handleTelegramStartParam = (tg: TelegramWebApp): void => {
  try {
    const startParam = tg.initDataUnsafe?.start_param;
    if (!startParam) {
      return;
    }
    if (sessionStorage.getItem(START_PARAM_KEY) === startParam) {
      return;
    }
    sessionStorage.setItem(START_PARAM_KEY, startParam);
    // Base64url 解码
    const base64 = startParam.replaceAll("-", "+").replaceAll("_", "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const slug = atob(padded);
    if (slug && slug.startsWith("/")) {
      window.location.href = slug;
    }
  } catch {
    // 解码失败时忽略
  }
};

export const initTelegram = (): TelegramWebApp | null => {
  if (initialized) {
    return getTelegram();
  }
  const tg = getTelegram();
  if (!tg) {
    return null;
  }
  initialized = true;

  initChrome(tg);

  tg.onEvent("themeChanged", () => {
    handleThemeChanged(tg);
  });

  handleTelegramStartParam(tg);

  return tg;
};
