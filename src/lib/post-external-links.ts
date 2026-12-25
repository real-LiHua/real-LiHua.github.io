import { createIcon } from "./post-icons";

/**
 * Check whether a link should be rewritten.
 * @param {HTMLAnchorElement} link - The link to check.
 * @returns {boolean} Whether the link is external and rewriteable.
 */
function shouldRewriteLink(link: HTMLAnchorElement): boolean {
  const originalUrl = new URL(link.href, window.location.href);
  const isHttp = originalUrl.protocol === "http:" || originalUrl.protocol === "https:";
  const isInternal = originalUrl.origin === window.location.origin;
  const isArchiveHost =
    originalUrl.hostname === "archive.org" || originalUrl.hostname.endsWith(".archive.org");
  return isHttp && !isInternal && !isArchiveHost;
}

/**
 * Create a group span for an external link and its archive lookup.
 * @returns {HTMLSpanElement} The group element.
 */
function createGroup(): HTMLSpanElement {
  const group = document.createElement("span");
  group.className = "external-link-group";
  return group;
}

/**
 * Create an Internet Archive lookup link for a URL.
 * @param {URL} originalUrl - The original URL.
 * @returns {HTMLAnchorElement} The archive lookup link.
 */
function createArchiveLink(originalUrl: URL): HTMLAnchorElement {
  const archiveLink = document.createElement("a");
  archiveLink.className = "archive-lookup";
  archiveLink.href = `https://web.archive.org/web/*/${encodeURIComponent(originalUrl.href)}`;
  archiveLink.target = "_blank";
  archiveLink.rel = "noopener noreferrer";
  archiveLink.setAttribute("aria-label", "查看 Internet Archive 快照");
  archiveLink.append(createIcon("archive"));
  return archiveLink;
}

/**
 * Add an Internet Archive lookup link to an external link.
 * @param {HTMLAnchorElement} link - The link to enhance.
 */
function addArchiveLookup(link: HTMLAnchorElement): void {
  const originalUrl = new URL(link.href, window.location.href);

  link.target = "_blank";
  link.rel = "noopener noreferrer";

  const group = createGroup();
  link.before(group);
  group.append(link);

  const archiveLink = createArchiveLink(originalUrl);
  group.append(archiveLink);
}

/**
 * Rewrite external links: open in new tab, add Internet Archive lookup.
 * @param {HTMLElement} articleContent - The article content element.
 */
export function handleExternalLinks(articleContent: HTMLElement): void {
  const links = [...articleContent.querySelectorAll<HTMLAnchorElement>("a[href]")];
  for (const link of links) {
    if (shouldRewriteLink(link)) {
      addArchiveLookup(link);
    }
  }
}
