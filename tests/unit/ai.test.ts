import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("sdk", () => ({ cache: {}, db: {} }));
vi.mock("sdk/db", () => ({ and: vi.fn<() => void>(), eq: vi.fn<() => void>() }));
vi.mock("@xsai/text", () => ({ generateText: vi.fn<() => void>() }));
vi.mock("@xsai/text-chat", () => ({ chat: vi.fn<() => void>() }));
vi.mock("../../src/bot/schema.js", () => ({ aiConversations: {} }));
vi.mock("../../src/bot/lib/notify-error.js", () => ({ notifyError: vi.fn<() => void>() }));
vi.mock("../../src/bot/lib/polyfills.js", () => ({ default: {} }));

import { truncateMessages } from "../../src/bot/lib/ai.js";

describe("truncateMessages", () => {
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
