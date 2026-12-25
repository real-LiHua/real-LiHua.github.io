import { expect, test } from "@playwright/test";

interface Color {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

function parseColor(value: string): Color {
  const channels = value.match(/[\d.]+/gu)?.map(Number) ?? [];
  return {
    alpha: channels[3] ?? 1,
    blue: channels[2] ?? 0,
    green: channels[1] ?? 0,
    red: channels[0] ?? 0,
  };
}

function over(foreground: Color, background: Color): Color {
  return {
    alpha: 1,
    blue: foreground.blue * foreground.alpha + background.blue * (1 - foreground.alpha),
    green: foreground.green * foreground.alpha + background.green * (1 - foreground.alpha),
    red: foreground.red * foreground.alpha + background.red * (1 - foreground.alpha),
  };
}

function luminance(color: Color): number {
  const channels = [color.red, color.green, color.blue].map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(first: Color, second: Color): number {
  const firstLuminance = luminance(first),
    secondLuminance = luminance(second);
  return (
    (Math.max(firstLuminance, secondLuminance) + 0.05) /
    (Math.min(firstLuminance, secondLuminance) + 0.05)
  );
}

test("light-mode code controls have visible boundaries on the dark code surface", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/posts/first-reading/");

  const raw = await page.evaluate(() => ({
    copyBackground: getComputedStyle(document.querySelector<HTMLElement>(".code-copy")!)
      .backgroundColor,
    copyBorder: getComputedStyle(document.querySelector<HTMLElement>(".code-copy")!).borderTopColor,
    copyColor: getComputedStyle(document.querySelector<HTMLElement>(".code-copy")!).color,
    dark: document.documentElement.classList.contains("dark"),
    languageBackground: getComputedStyle(document.querySelector<HTMLElement>(".code-language")!)
      .backgroundColor,
    languageBorder: getComputedStyle(document.querySelector<HTMLElement>(".code-language")!)
      .borderTopColor,
    languageColor: getComputedStyle(document.querySelector<HTMLElement>(".code-language")!).color,
    surface: getComputedStyle(document.querySelector<HTMLElement>(".code-block pre")!)
      .backgroundColor,
  }));

  expect(raw.dark).toBe(false);

  const surface = parseColor(raw.surface),
    controls = [
      {
        background: parseColor(raw.languageBackground),
        border: parseColor(raw.languageBorder),
        color: parseColor(raw.languageColor),
      },
      {
        background: parseColor(raw.copyBackground),
        border: parseColor(raw.copyBorder),
        color: parseColor(raw.copyColor),
      },
    ];

  for (const control of controls) {
    const textInk = over(control.color, surface),
      borderInk = over(control.border, surface);

    expect(contrast(textInk, surface)).toBeGreaterThanOrEqual(4.5);
    expect(control.border.alpha).toBeGreaterThanOrEqual(0.99);
    expect(contrast(borderInk, surface)).toBeGreaterThanOrEqual(8);
    expect(control.background.alpha).toBeGreaterThanOrEqual(0.08);
  }
});

test("short code blocks shrink to content with controls at the upper right", async ({ page }) => {
  await page.setViewportSize({ height: 800, width: 1280 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/posts/reading-code-samples/");

  const geometry = await page.evaluate(() => {
    const article = document.querySelector<HTMLElement>(".article")!.getBoundingClientRect(),
      block = document.querySelector<HTMLElement>(".code-block")!.getBoundingClientRect(),
      controls = document.querySelector<HTMLElement>(".code-controls")!.getBoundingClientRect();
    return {
      articleWidth: article.width,
      blockRightGap: block.right - controls.right,
      blockWidth: block.width,
    };
  });

  expect(geometry.blockWidth).toBeLessThan(geometry.articleWidth);
  expect(geometry.blockRightGap).toBeGreaterThanOrEqual(0);
  expect(geometry.blockRightGap).toBeLessThanOrEqual(16);
});
