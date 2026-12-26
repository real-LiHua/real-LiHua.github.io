import { describe, expect, it } from "vite-plus/test";

import { toBase64Url } from "../../src/bot/lib/base64-url";

describe("toBase64Url encoding", () => {
  it.each([
    ["", ""],
    ["a", "YQ"],
    ["ab", "YWI"],
    ["abc", "YWJj"],
    ["/posts/first-reading/", "L3Bvc3RzL2ZpcnN0LXJlYWRpbmcv"],
    ["中文", "5Lit5paH"],
    ["😀", "8J-YgA"],
    ["~~~", "fn5-"],
    ["????", "Pz8_Pw"],
    ["üÿ¿", "w7zDv8K_"],
    ["reply: 你好 😀", "cmVwbHk6IOS9oOWlvSDwn5iA"],
  ])("encodes %j as unpadded base64url", (input, expected) => {
    expect(toBase64Url(input)).toBe(expected);
  });

  it("uses only the URL-safe alphabet without padding", () => {
    const encoded = toBase64Url("???? ~~~ üÿ¿ 😀");

    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(encoded).not.toContain("=");
  });
});
