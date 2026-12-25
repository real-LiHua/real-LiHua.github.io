import type { OGImageOptions } from "astro-og-canvas";
import { OG_FONT_FAMILY, resolveMapleFontPath } from "./og-font";

type RGBColor = [red: number, green: number, blue: number];

/** Design tokens from DESIGN.md converted to the RGB values CanvasKit expects. */
const colors = {
  background: [248, 247, 241] as RGBColor,
  card: [252, 252, 249] as RGBColor,
  foreground: [27, 33, 25] as RGBColor,
  mutedForeground: [83, 91, 81] as RGBColor,
  primary: [66, 97, 64] as RGBColor,
};

export interface OgImageContent {
  title: string;
  description?: string;
}

let mapleFontPath: string | undefined;
const mapleFont = (): string => (mapleFontPath ??= resolveMapleFontPath());

/**
 * Build the branded 1200×630 card shared by every OpenGraph image.
 *
 * @param {OgImageContent} content - The article or page content to render.
 * @param {string} fontPath - The absolute path to the Maple Mono font file.
 * @returns {OGImageOptions} OpenGraph image options for `astro-og-canvas`.
 */
export function ogImageOptions(
  { title, description }: OgImageContent,
  fontPath: string = mapleFont(),
): OGImageOptions {
  return {
    bgGradient: [colors.card, colors.background],
    border: { color: colors.primary, side: "inline-start", width: 12 },
    description,
    font: {
      description: {
        color: colors.mutedForeground,
        families: [OG_FONT_FAMILY],
        lineHeight: 1.5,
        size: 34,
      },
      title: {
        color: colors.foreground,
        families: [OG_FONT_FAMILY],
        lineHeight: 1.25,
        size: 64,
      },
    },
    fonts: [fontPath],
    padding: 72,
    title,
  };
}
