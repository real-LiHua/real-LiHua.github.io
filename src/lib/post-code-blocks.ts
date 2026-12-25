import { createIcon } from "./post-icons";

function copyCode(code: HTMLElement, status: HTMLElement): void {
  navigator.clipboard
    .writeText(code.textContent.replace(/\n$/u, ""))
    .then(() => {
      status.textContent = "已复制到剪贴板";
    })
    .catch(() => {
      status.textContent = "复制失败";
    });
}

function createScroller(): HTMLDivElement {
  const scroller = document.createElement("div");
  scroller.className = "code-scroll";
  scroller.setAttribute("role", "region");
  scroller.setAttribute("aria-label", "可横向滚动的代码");
  scroller.tabIndex = 0;
  return scroller;
}

/**
 * Create controls container.
 * @param {string} language - The code language.
 * @returns {HTMLDivElement} The controls element.
 */
function createControls(language: string): HTMLDivElement {
  const controls = document.createElement("div");
  controls.className = "code-controls";
  if (language !== "") {
    const badge = document.createElement("span");
    badge.className = "code-language";
    badge.textContent = language;
    controls.append(badge);
  }
  return controls;
}

/**
 * Create a copy button for a code block.
 * @param {HTMLElement} code - The code element.
 * @param {HTMLElement} status - The status display element.
 * @returns {HTMLButtonElement} The copy button.
 */
function createCopyButton(code: HTMLElement, status: HTMLElement): HTMLButtonElement {
  const copyButton = document.createElement("button");
  copyButton.className = "code-copy";
  copyButton.type = "button";
  copyButton.setAttribute("aria-label", "复制代码");
  copyButton.title = "复制代码";
  copyButton.append(createIcon("copy"));
  copyButton.addEventListener("click", () => {
    copyCode(code, status);
  });
  return copyButton;
}

/**
 * Enhance a single code block.
 * @param {HTMLElement} pre - The pre element.
 * @param {HTMLElement} code - The code element.
 * @param {HTMLElement} status - The status display element.
 */
function enhanceCodeBlock(pre: HTMLElement, code: HTMLElement, status: HTMLElement): void {
  const block = document.createElement("div");
  block.className = "code-block";
  pre.before(block);

  const scroller = createScroller();
  block.append(scroller);
  scroller.append(pre);

  const controls = createControls(pre.dataset.language ?? "");
  controls.append(createCopyButton(code, status));
  block.append(controls);
}

/**
 * Wrap code blocks in scrollable containers with copy buttons.
 * @param {HTMLElement} articleContent - The article content element.
 * @param {HTMLElement} status - The status display element.
 */
export function handleCodeBlocks(articleContent: HTMLElement, status: HTMLElement): void {
  const pres = [...articleContent.querySelectorAll("pre")];
  for (const pre of pres) {
    const code = pre.querySelector("code");
    if (code !== null) {
      enhanceCodeBlock(pre, code, status);
    }
  }
}
