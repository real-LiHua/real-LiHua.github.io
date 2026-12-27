const glyph = (codePoint: number): string => String.fromCodePoint(codePoint);

/** Nerd Font (Font Awesome) glyphs bundled with Maple Mono NF. */
export const iconGlyphs = {
  archive: glyph(0xF1_87),
  arrowLeft: glyph(0xF0_60),
  arrowRight: glyph(0xF0_61),
  arrowUp: glyph(0xF0_62),
  book: glyph(0xF0_2D),
  close: glyph(0xF0_0D),
  copy: glyph(0xF0_C5),
  fileText: glyph(0xF0_F6),
  flask: glyph(0xF0_C3),
  home: glyph(0xF0_15),
  link: glyph(0xF0_C1),
  list: glyph(0xF0_3A),
  moon: glyph(0xF1_86),
  paperPlane: glyph(0xF1_D8),
  rss: glyph(0xF0_9E),
  search: glyph(0xF0_02),
  sun: glyph(0xF1_85),
  tag: glyph(0xF0_2C),
} as const;

export type IconName = keyof typeof iconGlyphs;
