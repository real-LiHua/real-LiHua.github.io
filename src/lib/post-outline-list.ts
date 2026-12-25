/**
 * Extract the visible text of a heading, removing any embedded buttons.
 * @param {HTMLElement} heading - The heading element.
 * @returns {string} The trimmed heading text.
 */
function extractHeadingText(heading: HTMLElement): string {
  const clone = heading.cloneNode(true);
  if (!(clone instanceof HTMLElement)) {
    return "";
  }
  const buttons = clone.querySelectorAll("button");
  for (const button of buttons) {
    button.remove();
  }
  return clone.textContent.trim();
}

/**
 * Prune ancestor outline levels that are not parents of the new level.
 * @param {{ level: number; item: HTMLLIElement }[]} outlineLevels - The outline levels stack.
 * @param {number} level - The new heading level.
 */
function pruneLevels(outlineLevels: { level: number; item: HTMLLIElement }[], level: number): void {
  let parentLevel = outlineLevels.at(-1);
  while (parentLevel !== undefined && parentLevel.level >= level) {
    outlineLevels.pop();
    parentLevel = outlineLevels.at(-1);
  }
}

/**
 * Create an outline list item link for a heading.
 * @param {HTMLElement} heading - The heading element.
 * @param {string} text - The heading text.
 * @returns {HTMLLIElement} The list item element.
 */
function createOutlineItem(heading: HTMLElement, text: string): HTMLLIElement {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = `#${heading.id}`;
  link.dataset.outlineTarget = heading.id;
  link.textContent = text;
  item.append(link);
  return item;
}

/**
 * Append an outline item under its parent or to the root list.
 * @param {{ level: number; item: HTMLLIElement }[]} outlineLevels - The outline levels stack.
 * @param {HTMLUListElement} outlineList - The root list element.
 * @param {HTMLLIElement} item - The list item to append.
 */
function appendOutlineItem(
  outlineLevels: { level: number; item: HTMLLIElement }[],
  outlineList: HTMLUListElement,
  item: HTMLLIElement,
): void {
  const parent = outlineLevels.at(-1)?.item;
  if (parent === undefined) {
    outlineList.append(item);
    return;
  }
  let children = parent.querySelector<HTMLUListElement>(":scope > ul");
  if (children === null) {
    children = document.createElement("ul");
    children.className = "outline-children";
    parent.append(children);
  }
  children.append(item);
}

/**
 * Build the outline list from article headings.
 * @param {HTMLElement[]} outlineHeadings - The heading elements.
 * @param {HTMLUListElement} outlineList - The list to populate.
 */
export function buildOutlineList(
  outlineHeadings: HTMLElement[],
  outlineList: HTMLUListElement,
): void {
  const outlineLevels: { level: number; item: HTMLLIElement }[] = [];
  for (const heading of outlineHeadings) {
    const text = extractHeadingText(heading);
    if (text !== "") {
      const level = Number(heading.tagName.slice(1));
      pruneLevels(outlineLevels, level);
      const item = createOutlineItem(heading, text);
      appendOutlineItem(outlineLevels, outlineList, item);
      outlineLevels.push({ item, level });
    }
  }
}
