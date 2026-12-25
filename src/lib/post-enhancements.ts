import { handleCodeBlocks } from "./post-code-blocks";
import { handleExternalLinks } from "./post-external-links";
import { handleHeadings } from "./post-headings";
import { handleOutlineWidget } from "./post-outline-widget";
import { handleTables } from "./post-tables";

/**
 * Create a status display element.
 * @returns {HTMLElement} The status element.
 */
function createStatusElement(): HTMLElement {
  const status = document.createElement("span");
  status.className = "sr-only";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  return status;
}

/**
 * Run all client-side enhancements on the article content.
 * @param {HTMLElement} article - The article element.
 * @param {HTMLElement} articleContent - The article content element.
 * @param {HTMLElement} status - The status display element.
 */
function enhanceArticleContent(
  article: HTMLElement,
  articleContent: HTMLElement,
  status: HTMLElement,
): void {
  handleExternalLinks(articleContent);
  handleCodeBlocks(articleContent, status);
  handleHeadings(article, status);
  handleTables(articleContent);
  handleOutlineWidget(article, articleContent, status);
}

/** Run all client-side enhancements on a post page. */
export function enhancePost(): void {
  const article = document.querySelector<HTMLElement>(".article");
  if (article === null) {
    return;
  }
  const articleContent = article.querySelector<HTMLElement>(".article-content");
  if (articleContent === null) {
    return;
  }

  const status = createStatusElement();
  articleContent.append(status);
  enhanceArticleContent(article, articleContent, status);
}
