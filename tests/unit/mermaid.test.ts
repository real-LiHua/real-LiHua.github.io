import { describe, expect, it } from "vite-plus/test";

import { markdownProcessor } from "../../src/lib/markdown";

const renderMarkdown = async (source: string): Promise<string> => {
  const renderer = await markdownProcessor.createRenderer({});
  const rendered = await renderer.render(source);
  return rendered.code;
};

describe("mermaid diagram rendering", () => {
  it("renders mermaid code blocks as static inline SVG", async () => {
    expect.hasAssertions();

    const html = await renderMarkdown("```mermaid\nflowchart LR\n  A[开始] --> B[结束]\n```");

    expect(html).toMatch(/<div class="mermaid" data-mermaid-ssg="true"/u);
    expect(html).toMatch(/<svg\b/u);
    expect(html).not.toContain("<pre");
  }, 10_000);

  it("styles diagrams with the site theme variables", async () => {
    expect.hasAssertions();

    const html = await renderMarkdown("```mermaid\nflowchart LR\n  A --> B\n```");

    for (const variable of ["--primary", "--background", "--foreground", "--muted"]) {
      expect(html).toContain(`var(${variable}`);
    }
  }, 10_000);

  it("keeps diagram geometry intact for CSS-based scaling", async () => {
    expect.hasAssertions();

    const html = await renderMarkdown("```mermaid\nflowchart LR\n  A --> B\n```");

    expect(html).toMatch(/<rect[^>]*\swidth="/u);
    expect(html).toMatch(/<svg[^>]*\sviewBox="/u);
  }, 10_000);

  it("falls back to a code block when a diagram cannot be rendered", async () => {
    expect.hasAssertions();

    const html = await renderMarkdown("```mermaid\n不是一张图的乱码 text\n```");

    expect(html).toMatch(/<pre class="mermaid"/u);
    expect(html).toContain("不是一张图的乱码");
    expect(html).not.toContain("data-mermaid-ssg");
  }, 10_000);

  it("leaves non-mermaid code blocks untouched", async () => {
    expect.hasAssertions();

    const html = await renderMarkdown("```ts\nconst answer = 42;\n```");

    expect(html).not.toContain("mermaid");
    expect(html).toMatch(/<pre\b/u);
  }, 10_000);
});
