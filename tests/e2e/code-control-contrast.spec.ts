import { expect, test } from "@playwright/test";

interface Color {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(value: string): Color {
  const channels = value.match(/[\d.]+/gu)?.map(Number) ?? [];
  return {
    r: channels[0] ?? 0,
    g: channels[1] ?? 0,
    b: channels[2] ?? 0,
    a: channels[3] ?? 1,
  };
}

function over(foreground: Color, background: Color): Color {
  return {
    r: foreground.r * foreground.a + background.r * (1 - foreground.a),
    g: foreground.g * foreground.a + background.g * (1 - foreground.a),
    b: foreground.b * foreground.a + background.b * (1 - foreground.a),
    a: 1,
  };
}

function luminance(color: Color): number {
  const channels = [color.r, color.g, color.b].map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrast(first: Color, second: Color): number {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test("light-mode code controls have visible boundaries on the dark code surface", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/posts/first-reading/");

  const raw = await page.evaluate(() => ({
    dark: document.documentElement.classList.contains("dark"),
    surface: getComputedStyle(document.querySelector<HTMLElement>(".code-block pre")!)
      .backgroundColor,
    languageColor: getComputedStyle(document.querySelector<HTMLElement>(".code-language")!).color,
    languageBorder: getComputedStyle(document.querySelector<HTMLElement>(".code-language")!)
      .borderTopColor,
    languageBackground: getComputedStyle(document.querySelector<HTMLElement>(".code-language")!)
      .backgroundColor,
    copyColor: getComputedStyle(document.querySelector<HTMLElement>(".code-copy")!).color,
    copyBorder: getComputedStyle(document.querySelector<HTMLElement>(".code-copy")!).borderTopColor,
    copyBackground: getComputedStyle(document.querySelector<HTMLElement>(".code-copy")!)
      .backgroundColor,
  }));
  expect(raw.dark).toBe(false);

  const surface = parseColor(raw.surface);
  const controls = [
    {
      color: parseColor(raw.languageColor),
      border: parseColor(raw.languageBorder),
      background: parseColor(raw.languageBackground),
    },
    {
      color: parseColor(raw.copyColor),
      border: parseColor(raw.copyBorder),
      background: parseColor(raw.copyBackground),
    },
  ];

  for (const control of controls) {
    const textInk = over(control.color, surface);
    const borderInk = over(control.border, surface);
    expect(contrast(textInk, surface)).toBeGreaterThanOrEqual(4.5);
    expect(control.border.a).toBeGreaterThanOrEqual(0.99);
    expect(contrast(borderInk, surface)).toBeGreaterThanOrEqual(8);
    expect(control.background.a).toBeGreaterThanOrEqual(0.08);
  }
});

test("short code blocks shrink to content with controls at the upper right", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/posts/reading-code-samples/");

  const geometry = await page.evaluate(() => {
    const article = document.querySelector<HTMLElement>(".article")!.getBoundingClientRect();
    const block = document.querySelector<HTMLElement>(".code-block")!.getBoundingClientRect();
    const controls = document.querySelector<HTMLElement>(".code-controls")!.getBoundingClientRect();
    return {
      articleWidth: article.width,
      blockWidth: block.width,
      blockRightGap: block.right - controls.right,
    };
  });

  expect(geometry.blockWidth).toBeLessThan(geometry.articleWidth);
  expect(geometry.blockRightGap).toBeGreaterThanOrEqual(0);
  expect(geometry.blockRightGap).toBeLessThanOrEqual(16);
});
