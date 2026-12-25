import { describe, expect, it } from "vite-plus/test";

import { resolveMapleFontPath } from "../../src/lib/og-font";

const noopListDirectory = (): string[] => [];

const cacheListDirectory = (directory: string): string[] =>
  directory === "/project/.cache/maple-font/input"
    ? ["MapleMonoNormal-NF-CN-Bold.ttf", "MapleMonoNormal-NF-CN-Regular.ttf"]
    : [];

const systemFontListDirectory = (directory: string): string[] =>
  directory === "/usr/share/fonts/maple" ? ["MapleMonoNormal-NF-CN-Regular.ttf"] : [];

describe("maple font path resolution", () => {
  it("uses MAPLE_FONT_PATH when it points to a file", () => {
    expect.hasAssertions();

    expect(
      resolveMapleFontPath({
        env: { MAPLE_FONT_PATH: "/fonts/custom/Maple.ttf" },
        exists: (path) => path === "/fonts/custom/Maple.ttf",
        home: "/home/reader",
        root: "/project",
      }),
    ).toBe("/fonts/custom/Maple.ttf");
  }, 10_000);

  it("reports a missing MAPLE_FONT_PATH instead of silently ignoring it", () => {
    expect.hasAssertions();

    expect(() =>
      resolveMapleFontPath({
        env: { MAPLE_FONT_PATH: "/fonts/missing.ttf" },
        exists: () => false,
        home: "/home/reader",
        root: "/project",
      }),
    ).toThrow(/MAPLE_FONT_PATH.*\/fonts\/missing\.ttf/u);
  }, 10_000);

  it("prefers the verified CI font cached in .cache/maple-font/input", () => {
    expect.hasAssertions();

    expect(
      resolveMapleFontPath({
        env: {},
        home: "/home/reader",
        listDirectory: cacheListDirectory,
        root: "/project",
      }),
    ).toBe("/project/.cache/maple-font/input/MapleMonoNormal-NF-CN-Regular.ttf");
  }, 10_000);
});

describe("maple font fallbacks", () => {
  it("falls back to the installed system font", () => {
    expect.hasAssertions();

    expect(
      resolveMapleFontPath({
        env: {},
        home: "/home/reader",
        listDirectory: systemFontListDirectory,
        root: "/project",
      }),
    ).toBe("/usr/share/fonts/maple/MapleMonoNormal-NF-CN-Regular.ttf");
  }, 10_000);

  it("explains how to provide the font when none is installed", () => {
    expect.hasAssertions();

    expect(() =>
      resolveMapleFontPath({
        env: {},
        home: "/home/reader",
        listDirectory: noopListDirectory,
        root: "/project",
      }),
    ).toThrow(/MAPLE_FONT_PATH/u);
  }, 10_000);
});
