interface OutlinePosition {
  left: number;
  top: number;
}

/**
 * Parse a saved outline position from localStorage.
 * @param {unknown} value - The raw value to parse.
 * @returns {OutlinePosition | null} The parsed position, or null when invalid.
 */
export function parseSavedOutlinePosition(value: unknown): OutlinePosition | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  if (!("left" in value) || !("top" in value)) {
    return null;
  }
  const { left, top } = value as { left?: unknown; top?: unknown };
  if (typeof left !== "number" || !Number.isFinite(left)) {
    return null;
  }
  if (typeof top !== "number" || !Number.isFinite(top)) {
    return null;
  }
  return { left, top };
}

interface PanelLayout {
  width: number;
  left: number;
  maxHeight: number;
}

function computePanelLayout(toggleRect: DOMRect): PanelLayout {
  const gap = 8,
    margin = 8;
  const leftSpace = Math.max(0, toggleRect.left - margin - gap);
  const rightSpace = Math.max(0, window.innerWidth - toggleRect.right - margin - gap);
  const side = leftSpace >= rightSpace ? "left" : "right";
  const availableSpace = side === "left" ? leftSpace : rightSpace;
  const width = Math.min(320, availableSpace);
  const left = side === "left" ? toggleRect.left - gap - width : toggleRect.right + gap;
  const maxHeight = Math.max(
    0,
    Math.min(window.innerHeight * 0.65, window.innerHeight - margin * 2),
  );
  return { left, maxHeight, width };
}

/**
 * Position the outline panel relative to the toggle button.
 * @param {HTMLElement} outlinePanel - The panel element.
 * @param {HTMLButtonElement} outlineToggle - The toggle button.
 */
export function positionOutlinePanel(
  outlinePanel: HTMLElement,
  outlineToggle: HTMLButtonElement,
): void {
  if (outlinePanel.hidden === true) {
    return;
  }
  const toggleRect = outlineToggle.getBoundingClientRect();
  const layout = computePanelLayout(toggleRect);
  const margin = 8;

  outlinePanel.style.width = `${layout.width}px`;
  outlinePanel.style.left = `${layout.left}px`;
  outlinePanel.style.maxHeight = `${layout.maxHeight}px`;
  outlinePanel.style.top = `${Math.min(
    Math.max(margin, toggleRect.top),
    Math.max(margin, window.innerHeight - outlinePanel.offsetHeight - margin),
  )}px`;
}

/**
 * Handle expanding the outline panel.
 * @param {HTMLButtonElement} outlineToggle - The toggle button.
 * @param {HTMLElement} outlinePanel - The panel element.
 */
export function handleExpanded(outlineToggle: HTMLButtonElement, outlinePanel: HTMLElement): void {
  outlinePanel.hidden = false;
  positionOutlinePanel(outlinePanel, outlineToggle);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    outlinePanel.dataset.state = "open";
    return;
  }
  outlinePanel.dataset.state = "opening";
  requestAnimationFrame(() => {
    if (outlinePanel.hidden !== true) {
      outlinePanel.dataset.state = "open";
    }
  });
}

/**
 * Handle collapsing the outline panel.
 * @param {HTMLButtonElement} outlineToggle - The toggle button.
 * @param {HTMLElement} outlinePanel - The panel element.
 */
export function handleCollapsed(outlineToggle: HTMLButtonElement, outlinePanel: HTMLElement): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    outlinePanel.hidden = true;
    outlinePanel.dataset.state = "closed";
    return;
  }
  outlinePanel.dataset.state = "closing";
  window.setTimeout(() => {
    if (outlinePanel.dataset.state === "closing") {
      outlinePanel.hidden = true;
      outlinePanel.dataset.state = "closed";
    }
  }, 80);
}
