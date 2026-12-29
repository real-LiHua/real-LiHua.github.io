const glyph = (codePoint: number): string => String.fromCodePoint(codePoint);

/** Nerd Font (Font Awesome) glyphs bundled with Maple Mono NF. */
export const iconGlyphs = {
  archive: glyph(0xf1_87),
  arrowLeft: glyph(0xf0_60),
  arrowRight: glyph(0xf0_61),
  arrowUp: glyph(0xf0_62),
  book: glyph(0xf0_2d),
  close: glyph(0xf0_0d),
  copy: glyph(0xf0_c5),
  fileText: glyph(0xf0_f6),
  flask: glyph(0xf0_c3),
  home: glyph(0xf0_15),
  link: glyph(0xf0_c1),
  list: glyph(0xf0_3a),
  moon: glyph(0xf1_86),
  paperPlane: glyph(0xf1_d8),
  rss: glyph(0xf0_9e),
  search: glyph(0xf0_02),
  sun: glyph(0xf1_85),
  tag: glyph(0xf0_2c),
} as const;

export type IconName = keyof typeof iconGlyphs;
