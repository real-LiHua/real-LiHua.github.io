import { iconGlyphs, type IconName } from "./icons";

/**
 * Create a Material Symbols icon span.
 * @param {IconName} name - The icon name.
 * @returns {HTMLSpanElement} The icon span element.
 */
export function createIcon(name: IconName): HTMLSpanElement {
  const icon = document.createElement("span");
  icon.className = "nf-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = iconGlyphs[name];
  return icon;
}
