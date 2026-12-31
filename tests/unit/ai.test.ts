import { describe, expect, it, vi } from "vite-plus/test";

vi.mock(import("sdk"), () => ({ cache: {}, db: {} }));
vi.mock(import("sdk/db"), () => ({ and: vi.fn<() => void>(), eq: vi.fn<() => void>() }));
vi.mock(import("@xsai/text"), () => ({ generateText: vi.fn<() => void>() }));
vi.mock(import("@xsai/text-chat"), () => ({ chat: vi.fn<() => void>() }));
vi.mock(import("../../src/bot/schema.js"), () => ({ aiConversations: {} }));
vi.mock(import("../../src/bot/lib/notify-error.js"), () => ({ notifyError: vi.fn<() => void>() }));
vi.mock(import("../../src/bot/lib/polyfills.js"), () => ({ default: {} }));

import { truncateMessages } from "../../src/bot/lib/ai.js";

describe('truncateMessages', () => {
  it("keeps system messages before non-system messages", () => {
    const result = truncateMessages([
      { content: "system prompt", role: "system" },
      { content: "你好", role: "user" },
    ]);

    expect(result.map((message) => message.role)).toStrictEqual(["system", "user"]);
    expect(result.map((message) => message.content)).toStrictEqual(["system prompt", "你好"]);
  });

  it("preserves chronological order of non-system messages", () => {
    const result = truncateMessages([
      { content: "system prompt", role: "system" },
      { content: "h1", role: "user" },
      { content: "h2", role: "assistant" },
      { content: "u", role: "user" },
    ]);

    expect(result.map((message) => message.content)).toStrictEqual([
      "system prompt",
      "h1",
      "h2",
      "u",
    ]);
  });
});
