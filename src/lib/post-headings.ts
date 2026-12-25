import { createIcon } from "./post-icons";

/**
 * Generate a unique ID for a heading.
 * @param {HTMLElement} heading - The heading element.
 * @param {number} index - The heading index.
 * @param {Set<string>} headingIds - Set of already used IDs.
 * @returns {string} The generated ID.
 */
function generateHeadingId(heading: HTMLElement, index: number, headingIds: Set<string>): string {
  const baseId =
    heading.id ||
    heading.textContent
      .trim()
      .toLowerCase()
      .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
      .replaceAll(/^-|-$/gu, "") ||
    `heading-${index + 1}`;
  let id = baseId;
  let suffix = 1;
  while (headingIds.has(id)) {
    id = `${baseId}-${suffix + 1}`;
    suffix += 1;
  }
  return id;
}

/**
 * Copy a heading link to the clipboard.
 * @param {string} headingId - The heading ID.
 * @param {HTMLElement} status - The status display element.
 */
async function copyHeadingLink(headingId: string, status: HTMLElement): Promise<void> {
  try {
    const headingUrl = new URL(window.location.href);
    headingUrl.hash = headingId;
    await navigator.clipboard.writeText(headingUrl.toString());
    status.textContent = "标题链接已复制";
  } catch {
    status.textContent = "复制失败";
  }
}

/**
 * Create a copy button for a heading.
 * @param {string} headingId - The heading ID.
 * @param {HTMLElement} status - The status display element.
 * @returns {HTMLButtonElement} The copy button.
 */
function createHeadingCopyButton(headingId: string, status: HTMLElement): HTMLButtonElement {
  const copyButton = document.createElement("button");
  copyButton.className = "heading-copy";
  copyButton.type = "button";
  copyButton.setAttribute("aria-label", "复制标题链接");
  copyButton.title = "复制标题链接";
  copyButton.append(createIcon("link"));
  copyButton.addEventListener("click", async () => {
    await copyHeadingLink(headingId, status);
  });
  return copyButton;
}

/**
 * Wrap a heading and its copy button in a group div.
 * @param {HTMLElement} heading - The heading element.
 * @param {HTMLButtonElement} copyButton - The copy button element.
 */
function wrapHeadingInGroup(heading: HTMLElement, copyButton: HTMLButtonElement): void {
  const headingGroup = document.createElement("div");
  headingGroup.className = "heading-group";
  heading.before(headingGroup);
  headingGroup.append(heading, copyButton);
}

/**
 * Add stable IDs and copy-link buttons to headings.
 * @param {HTMLElement} article - The article element.
 * @param {HTMLElement} status - The status display element.
 */
export function handleHeadings(article: HTMLElement, status: HTMLElement): void {
  const headingIds = new Set<string>();
  const headings = [...article.querySelectorAll("h1, h2, h3, h4, h5, h6")];
  for (const [index, heading] of headings.entries()) {
    if (heading instanceof HTMLElement) {
      const id = generateHeadingId(heading, index, headingIds);
      headingIds.add(id);
      heading.id = id;

      const copyButton = createHeadingCopyButton(id, status);
      wrapHeadingInGroup(heading, copyButton);
    }
  }
}
