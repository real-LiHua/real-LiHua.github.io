import { describe, expect, it } from "vite-plus/test";

import { nicknameOf } from "../../src/lib/nickname";

describe("nickname derivation", () => {
  it("joins first and last name with a single space", () => {
    expect.hasAssertions();

    expect(nicknameOf({ first_name: "Ada", last_name: "Lovelace" })).toBe("Ada Lovelace");
  }, 10_000);

  it("trims stray whitespace and collapses nothing else", () => {
    expect.hasAssertions();

    expect(nicknameOf({ first_name: "  张  ", last_name: "  三  " })).toBe("张 三");
  }, 10_000);

  it("uses just the first or just the last name when only one exists", () => {
    expect.hasAssertions();

    expect(nicknameOf({ first_name: "Ada" })).toBe("Ada");
    expect(nicknameOf({ last_name: "Lovelace" })).toBe("Lovelace");
  }, 10_000);

  it("falls back to @username when both name parts are missing", () => {
    expect.hasAssertions();

    expect(nicknameOf({ username: "ada" })).toBe("@ada");
    expect(nicknameOf({ first_name: "  ", last_name: " ", username: "ada" })).toBe("@ada");
  }, 10_000);

  it("returns the unknown-user placeholder when nothing is available", () => {
    expect.hasAssertions();

    expect(nicknameOf(null)).toBe("未知用户");
    expect(nicknameOf({})).toBe("未知用户");
    expect(nicknameOf({ first_name: "", last_name: "", username: "" })).toBe("未知用户");
  }, 10_000);

  it("keeps markup in the nickname verbatim (escapes nothing, interprets nothing)", () => {
    expect.hasAssertions();

    const payload = "<img src=x onerror=alert(1)>";

    expect(nicknameOf({ first_name: payload })).toBe(payload);
  }, 10_000);
});
