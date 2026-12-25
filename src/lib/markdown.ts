import { mermaidHast, mermaidMdast } from "@xingwangzhe/satteri-mermaid";
import { satteri } from "@astrojs/markdown-satteri";

/**
 * Diagram colors reuse the site palette via CSS variables (with literal fallbacks) so build-time
 * SVG follows the light/dark theme at view time.
 *
 * `responsive: false` keeps element dimensions in the SVG: the plugin's responsive transform strips
 * every `width`/`height` attribute, which erases node `<rect>` geometry. Scaling is handled in
 * `global.css` instead (`.mermaid svg { max-width: 100%; height: auto; }`).
 */
const mermaidTheme = {
  font: "Maple Mono Normal NF CN, Noto Sans CJK SC, monospace",
  responsive: false,
  theme: "modern",
  themeOverrides: {
    background: "var(--background, #fff)",
    clusterBackground: "var(--card, #fff)",
    clusterBorder: "var(--border, #ccc)",
    edgeLabelBackground: "var(--card, #fff)",
    lineColor: "var(--primary, #4c7c54)",
    primaryBorderColor: "var(--primary, #4c7c54)",
    primaryColor: "var(--muted, #eee)",
    primaryTextColor: "var(--foreground, #111)",
    secondaryColor: "var(--secondary, #e5e5e5)",
    sequenceActivationBorder: "var(--primary, #4c7c54)",
    sequenceActivationFill: "var(--secondary, #e5e5e5)",
    sequenceActorBorder: "var(--primary, #4c7c54)",
    sequenceActorFill: "var(--muted, #eee)",
    sequenceActorLine: "var(--border, #ccc)",
    sequenceNoteBorder: "var(--primary, #4c7c54)",
    sequenceNoteFill: "var(--accent, #e8e8e8)",
    tertiaryColor: "var(--accent, #e8e8e8)",
    textColor: "var(--muted-foreground, #666)",
  },
} as const;

export const markdownProcessor = satteri({
  hastPlugins: [mermaidHast(mermaidTheme)],
  mdastPlugins: [mermaidMdast()],
});
