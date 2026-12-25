/**
 * Create a table scroll region.
 * @returns {HTMLDivElement} The region element.
 */
function createTableRegion(): HTMLDivElement {
  const region = document.createElement("div");
  region.className = "table-scroll";
  region.setAttribute("role", "region");
  region.setAttribute("aria-label", "可横向滚动的表格");
  region.tabIndex = 0;
  return region;
}

/**
 * Wrap tables in scrollable containers.
 * @param {HTMLElement} articleContent - The article content element.
 */
export function handleTables(articleContent: HTMLElement): void {
  const tables = [...articleContent.querySelectorAll("table")];
  for (const table of tables) {
    const region = createTableRegion();
    table.before(region);
    region.append(table);
  }
}
