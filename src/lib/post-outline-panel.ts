import { handleCollapsed, handleExpanded } from "./post-outline-state";

interface OutlinePanelRefs {
  panel: HTMLElement;
  toggle: HTMLButtonElement;
  list: HTMLUListElement;
  headings: HTMLElement[];
}

/**
 * Update aria-current on outline links.
 * @param {HTMLAnchorElement | undefined} activeLinkElement - The active link.
 * @param {HTMLAnchorElement[]} outlineLinks - All outline links.
 */
function activeLink(
  activeLinkElement: HTMLAnchorElement | undefined,
  outlineLinks: HTMLAnchorElement[],
): void {
  for (const link of outlineLinks) {
    if (link === activeLinkElement) {
      link.setAttribute("aria-current", "location");
    } else {
      link.removeAttribute("aria-current");
    }
  }
}

/**
 * Set the expanded state of the outline panel.
 * @param {boolean} expanded - Whether the panel is expanded.
 * @param {HTMLButtonElement} outlineToggle - The toggle button.
 * @param {HTMLElement} outlinePanel - The panel element.
 */
function setExpanded(
  expanded: boolean,
  outlineToggle: HTMLButtonElement,
  outlinePanel: HTMLElement,
): void {
  outlineToggle.setAttribute("aria-expanded", String(expanded));
  const label = expanded ? "关闭文章目录" : "打开文章目录";
  outlineToggle.setAttribute("aria-label", label);
  outlineToggle.title = label;

  if (expanded) {
    handleExpanded(outlineToggle, outlinePanel);
  } else {
    handleCollapsed(outlineToggle, outlinePanel);
  }
}

/**
 * Move the active index forward while headings are above the reading line.
 * @param {HTMLElement[]} outlineHeadings - The heading elements.
 * @param {number} startIndex - The starting index.
 * @param {number} readingLine - The reading zone threshold.
 * @returns {number} The updated index.
 */
function moveIndexForward(
  outlineHeadings: HTMLElement[],
  startIndex: number,
  readingLine: number,
): number {
  let index = startIndex;
  while (index + 1 < outlineHeadings.length) {
    const next = outlineHeadings[index + 1];
    if (next.getBoundingClientRect().top > readingLine) {
      break;
    }
    index += 1;
  }
  return index;
}

/**
 * Move the active index backward while headings are below the reading line.
 * @param {HTMLElement[]} outlineHeadings - The heading elements.
 * @param {number} startIndex - The starting index.
 * @param {number} readingLine - The reading zone threshold.
 * @returns {number} The updated index.
 */
function moveIndexBackward(
  outlineHeadings: HTMLElement[],
  startIndex: number,
  readingLine: number,
): number {
  let index = startIndex;
  while (index > 0) {
    const current = outlineHeadings[index];
    if (current.getBoundingClientRect().top <= readingLine) {
      break;
    }
    index -= 1;
  }
  return index;
}

/**
 * Find the index of the heading currently in the reading zone.
 * @param {HTMLElement[]} outlineHeadings - The heading elements.
 * @param {number} activeIndex - The current active index.
 * @returns {number} The updated active index.
 */
function findActiveHeadingIndex(outlineHeadings: HTMLElement[], activeIndex: number): number {
  const readingLine = window.innerHeight * 0.35;
  return moveIndexBackward(
    outlineHeadings,
    moveIndexForward(outlineHeadings, activeIndex, readingLine),
    readingLine,
  );
}

/**
 * Handle Escape key on the outline panel.
 * @param {KeyboardEvent} event - The keyboard event.
 * @param {HTMLButtonElement} outlineToggle - The toggle button.
 * @param {HTMLElement} outlinePanel - The panel element.
 */
function onPanelKeydown(
  event: KeyboardEvent,
  outlineToggle: HTMLButtonElement,
  outlinePanel: HTMLElement,
): void {
  if (event.key !== "Escape") {
    return;
  }
  event.preventDefault();
  setExpanded(false, outlineToggle, outlinePanel);
  outlineToggle.focus();
}

/**
 * Handle toggle click to expand/collapse the panel.
 * @param {HTMLButtonElement} outlineToggle - The toggle button.
 * @param {HTMLElement} outlinePanel - The panel element.
 */
function onToggleClick(outlineToggle: HTMLButtonElement, outlinePanel: HTMLElement): void {
  setExpanded(outlineToggle.getAttribute("aria-expanded") !== "true", outlineToggle, outlinePanel);
}

/**
 * Set up outline panel positioning and expand/collapse behavior.
 * @param {OutlinePanelRefs} refs - The outline panel element references.
 */
export function setupOutlinePanel(refs: OutlinePanelRefs): void {
  const { panel, toggle, list, headings } = refs;
  const outlineLinks = [...list.querySelectorAll<HTMLAnchorElement>("a")];
  let activeIndex = 0;

  panel.addEventListener("keydown", (event) => {
    onPanelKeydown(event, toggle, panel);
  });

  const updateCurrentHeading = (): void => {
    activeIndex = findActiveHeadingIndex(headings, activeIndex);
    const heading = headings[activeIndex];
    activeLink(
      outlineLinks.find((link) => link.dataset.outlineTarget === heading.id),
      outlineLinks,
    );
    if (toggle.getAttribute("aria-expanded") === "true") {
      outlineLinks
        .find((link) => link.dataset.outlineTarget === heading.id)
        ?.scrollIntoView({ block: "nearest" });
    }
  };

  const scheduleCurrentHeadingUpdate = (): void => {
    requestAnimationFrame(() => {
      updateCurrentHeading();
    });
  };

  toggle.addEventListener("click", () => {
    onToggleClick(toggle, panel);
  });

  for (const eventType of ["scroll", "resize", "hashchange"]) {
    window.addEventListener(eventType, scheduleCurrentHeadingUpdate, {
      passive: eventType === "scroll",
    });
  }
  scheduleCurrentHeadingUpdate();
}
