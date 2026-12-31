import { describe, expect, it, vi } from "vite-plus/test";

interface SendMessagePayload {
  chat_id: number;
  text: string;
}

const sendMessage = vi.fn<(payload: SendMessagePayload) => Promise<unknown>>();

vi.mock(import("sdk"), () => ({
  api: {
    getChat: () => Promise.resolve(null),
    getChatAdministrators: () => Promise.resolve(null),
    getChatMember: () => Promise.resolve(null),
    getChatMemberCount: () => Promise.resolve(null),
    sendMessage: (payload: SendMessagePayload) => sendMessage(payload),
  },
}));

const loadAdminLog = async (adminChatId: string) => {
  vi.resetModules();
  vi.stubEnv("TSDOWN_ADMIN_CHAT_ID", adminChatId);
  return import("../../src/bot/lib/admin-log.js");
};

describe("admin log", () => {
  it("sends the full request to the admin chat", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    const { logAIMessages } = await loadAdminLog("42");

    await logAIMessages("ai request", 11, 22, [
      { content: "system prompt", role: "system" },
      { content: "hello", role: "user" },
      { content: "hi", role: "assistant" },
      { content: "again", role: "user" },
    ]);

    expect(sendMessage).toHaveBeenCalledTimes(1);
    const [call] = sendMessage.mock.calls;
    expect(call[0].chat_id).toBe(42);
    expect(call[0].text).toContain("[ai request] chat=11 user=22 messages=4");
    expect(call[0].text).toContain("--- system ---\nsystem prompt");
    expect(call[0].text).toContain("--- assistant ---\nhi");
  });

  it("splits long requests into chunks that stay within the Telegram limit", async () => {
    expect.hasAssertions();
    const { logAIMessages } = await loadAdminLog("42");

    await logAIMessages("ai request", 11, 22, [
      { content: `${"x".repeat(9000)}\ntail`, role: "user" },
    ]);

    expect(sendMessage.mock.calls.length).toBeGreaterThan(1);
    const texts = sendMessage.mock.calls.map((call) => call[0].text);
    for (const text of texts) {
      expect(text.length).toBeLessThanOrEqual(4096);
    }
    const joined = texts.map((text) => text.replace(/^\[part \d+\/\d+\] /u, "")).join("");
    expect(joined).toContain("x".repeat(9000));
    expect(joined).toContain("tail");
  });

  it("skips delivery when no admin chat id is configured", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    const { logAIMessages } = await loadAdminLog("not-a-number");

    await logAIMessages("ai request", 11, 22, [{ content: "hello", role: "user" }]);

    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("never lets log delivery failures mask the conversation", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockRejectedValue(new Error("telegram down"));
    const { logAIMessages } = await loadAdminLog("42");

    await expect(
      logAIMessages("ai request", 11, 22, [{ content: "hello", role: "user" }]),
    ).resolves.toBeUndefined();
  });
});
