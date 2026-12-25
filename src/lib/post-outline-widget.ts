import { setupOutlineDrag } from "./post-outline-drag";
import { buildOutlineList } from "./post-outline-list";
import { setupOutlinePanel } from "./post-outline-panel";
import { positionOutlinePanel } from "./post-outline-state";

interface OutlineElements {
  backToTop: HTMLButtonElement | null;
  list: HTMLUListElement;
  panel: HTMLElement;
  toggle: HTMLButtonElement;
  widget: HTMLElement;
}

/**
 * Query all outline-related DOM elements.
 * @param {HTMLElement} _article - The article element (unused, kept for signature).
 * @returns {OutlineElements | null} The elements, or null when missing required ones.
 */
function queryOutlineElements(_article: HTMLElement): OutlineElements | null {
  const widget = document.querySelector<HTMLElement>("[data-outline-widget]");
  const toggle = document.querySelector<HTMLButtonElement>("[data-outline-toggle]");
  const panel = document.querySelector<HTMLElement>("[data-outline-panel]");
  const list = document.querySelector<HTMLUListElement>("[data-outline-list]");
  const backToTop = document.querySelector<HTMLButtonElement>("[data-back-to-top]");
  if (!widget || !toggle || !panel || !list) {
    return null;
  }
  return { backToTop, list, panel, toggle, widget };
}

/**
 * Set up the back-to-top button click handler.
 * @param {HTMLButtonElement | null} backToTop - The back-to-top button.
 */
function setupBackToTop(backToTop: HTMLButtonElement | null): void {
  if (!backToTop) {
    return;
  }
  backToTop.addEventListener("click", () => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      behavior: reducedMotion ? "auto" : "smooth",
      top: 0,
    });
  });
}

/**
 * Set the outline widget position.
 * @param {HTMLElement} widget - The widget element.
 * @param {number} left - The left position.
 * @param {number} top - The top position.
 */
function setOutlinePositionForWidget(widget: HTMLElement, left: number, top: number): void {
  const rect = widget.getBoundingClientRect();
  widget.style.transform = "none";
  widget.style.left = `${Math.min(
    Math.max(0, left),
    Math.max(0, window.innerWidth - rect.width),
  )}px`;
  widget.style.top = `${Math.min(
    Math.max(0, top),
    Math.max(0, window.innerHeight - rect.height),
  )}px`;
  widget.style.right = "auto";
  widget.style.bottom = "auto";
}

/**
 * Save the outline widget position to localStorage.
 * @param {HTMLElement} widget - The widget element.
 */
function saveOutlinePositionForWidget(widget: HTMLElement): void {
  const rect = widget.getBoundingClientRect();
  try {
    localStorage.setItem(
      "article-outline-position",
      JSON.stringify({ left: rect.left, top: rect.top }),
    );
  } catch {
    // Ignore
  }
}

/**
 * Set up outline resize handling.
 * @param {HTMLElement} outlineWidget - The widget element.
 * @param {HTMLElement} outlinePanel - The panel element.
 * @param {HTMLButtonElement} outlineToggle - The toggle button.
 */
function setupOutlineResize(
  outlineWidget: HTMLElement,
  outlinePanel: HTMLElement,
  outlineToggle: HTMLButtonElement,
): void {
  window.addEventListener("resize", () => {
    if (outlineWidget.style.left && outlineWidget.style.top) {
      const rect = outlineWidget.getBoundingClientRect();
      const left = Math.min(rect.left, Math.max(0, window.innerWidth - rect.width));
      const top = Math.min(rect.top, Math.max(0, window.innerHeight - rect.height));
      setOutlinePositionForWidget(outlineWidget, left, top);
      saveOutlinePositionForWidget(outlineWidget);
    }
    positionOutlinePanel(outlinePanel, outlineToggle);
  });
}

/**
 * Build the outline list and hide the widget when empty.
 * @param {HTMLElement[]} outlineHeadings - The heading elements.
 * @param {OutlineElements} elements - The outline DOM elements.
 * @returns {boolean} False when the widget should be hidden.
 */
function setupOutlineContent(outlineHeadings: HTMLElement[], elements: OutlineElements): boolean {
  setupBackToTop(elements.backToTop);
  buildOutlineList(outlineHeadings, elements.list);
  if (elements.list.childElementCount === 0) {
    elements.widget.hidden = true;
    return false;
  }
  return true;
}

/**
 * Set the initial expanded state.
 * @param {HTMLButtonElement} outlineToggle - The toggle button.
 * @param {HTMLElement} outlinePanel - The panel element.
 */
function setExpandedByDefault(outlineToggle: HTMLButtonElement, outlinePanel: HTMLElement): void {
  const expanded = window.matchMedia("(min-width: 64rem)").matches;
  outlineToggle.setAttribute("aria-expanded", String(expanded));
  const label = expanded ? "关闭文章目录" : "打开文章目录";
  outlineToggle.setAttribute("aria-label", label);
  outlineToggle.title = label;
  if (expanded) {
    outlinePanel.hidden = false;
  }
}

/**
 * Set up outline widget behavior (resize, expand).
 * @param {HTMLElement} widget - The widget element.
 * @param {HTMLButtonElement} toggle - The toggle button.
 * @param {HTMLElement} panel - The panel element.
 */
function setupWidgetBehavior(
  widget: HTMLElement,
  toggle: HTMLButtonElement,
  panel: HTMLElement,
): void {
  setupOutlineResize(widget, panel, toggle);
  setExpandedByDefault(toggle, panel);
}

/**
 * Build the floating outline widget with drag, scroll tracking, and expand/collapse.
 * @param {HTMLElement} article - The article element.
 * @param {HTMLElement} _articleContent - The article content element (unused).
 * @param {HTMLElement} status - The status display element.
 */
export function handleOutlineWidget(
  article: HTMLElement,
  _articleContent: HTMLElement,
  status: HTMLElement,
): void {
  const outlineHeadings = [...article.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")];
  const elements = queryOutlineElements(article);
  if (elements === null) {
    return;
  }
  if (!setupOutlineContent(outlineHeadings, elements)) {
    return;
  }

  setupOutlinePanel({
    headings: outlineHeadings,
    list: elements.list,
    panel: elements.panel,
    toggle: elements.toggle,
  });

  setupWidgetBehavior(elements.widget, elements.toggle, elements.panel);
  setupOutlineDrag({
    panel: elements.panel,
    status,
    toggle: elements.toggle,
    widget: elements.widget,
  });
}
