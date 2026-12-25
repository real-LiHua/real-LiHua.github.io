import { expect, test } from "@playwright/test";

test("RSS endpoint includes published entries and excludes previews", async ({ request, page }) => {
  const response = await request.get("/rss.xml");

  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/xml");

  const xml = await response.text(),
    parsed = await page.evaluate((source) => {
      const document = new DOMParser().parseFromString(source, "application/xml");
      return {
        parseError: document.querySelector("parsererror")?.textContent,
        root: document.documentElement.localName,
        titles: [...document.querySelectorAll("item > title")].map((title) => title.textContent),
        version: document.documentElement.getAttribute("version"),
      };
    }, xml);

  expect(parsed).toEqual({
    parseError: undefined,
    root: "rss",
    titles: ["把阅读留给一页纸"],
    version: "2.0",
  });
});
