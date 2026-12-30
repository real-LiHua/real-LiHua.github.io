import { describe, expect, it, vi } from "vite-plus/test";

interface SendMessagePayload {
  chat_id: number;
  text: string;
}

const sendMessage = vi.fn<(payload: SendMessagePayload) => Promise<unknown>>();
const getMe = vi.fn<() => Promise<unknown>>();

vi.mock(import("sdk"), () => ({
  api: {
    getMe: () => getMe(),
    sendMessage: (payload: SendMessagePayload) => sendMessage(payload),
  },
  cache: { get: vi.fn<() => Promise<unknown>>() },
  db: { $count: vi.fn<() => Promise<number>>() },
  fetch: vi.fn<() => Promise<unknown>>(),
  kv: { get: vi.fn<() => Promise<unknown>>() },
  tasks: { enqueue: vi.fn<() => Promise<void>>() },
}));
vi.mock(import("sdk/db"), () => ({
  and: vi.fn<() => unknown>(),
  eq: vi.fn<() => unknown>(),
}));
vi.mock(import("../../src/bot/schema.js"), () => ({ comments: {} }));
vi.mock(import("../../src/bot/lib/ai.js"), () => ({}));
vi.mock(import("../../src/bot/lib/notification-message.js"), () => ({
  findNotificationMessage: vi.fn<() => Promise<null>>(),
}));
vi.mock(import("../../src/bot/lib/polyfills.js"), () => ({}));

const loadRepl = async (adminChatId = "42") => {
  vi.resetModules();
  vi.stubEnv("TSDOWN_ADMIN_CHAT_ID", adminChatId);
  return import("../../src/bot/lib/repl.js");
};

const baseInput = {
  chatId: 7,
  message: { text: "/repl 1 + 1" },
  tgUserId: 42,
};

describe("bot admin repl — execution", () => {
  it("evaluates expressions with awaited SDK bindings and sends results to admin", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    getMe.mockReset().mockResolvedValue({ id: 99 });
    const { runRepl } = await loadRepl();

    await runRepl({ ...baseInput, code: "await api.getMe()" });

    expect(getMe).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0][0]).toStrictEqual({
      chat_id: 42,
      text: '[repl] {\n  "id": 99\n}',
    });
  });

  it("executes statements with explicit return and message context bindings", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    const { runRepl } = await loadRepl();

    await runRepl({
      ...baseInput,
      code: `const x = 3; return { chat: chatId, user: tgUserId, text: message.text, x };`,
    });

    expect(sendMessage.mock.calls[0][0].text).toContain('"chat": 7');
    expect(sendMessage.mock.calls[0][0].text).toContain('"user": 42');
    expect(sendMessage.mock.calls[0][0].text).toContain('"x": 3');
  });

  it("serializes undefined, circular references and bigints safely", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    const { runRepl } = await loadRepl();

    await runRepl({ ...baseInput, code: "void 0" });
    expect(sendMessage.mock.calls[0][0].text).toBe("[repl] undefined");

    sendMessage.mockReset().mockResolvedValue({});
    await runRepl({
      ...baseInput,
      code: "const o = { big: 10n }; o.self = o; return o;",
    });
    expect(sendMessage.mock.calls[0][0].text).toContain("10n");
    expect(sendMessage.mock.calls[0][0].text).toContain("[Circular]");
  });

  it("splits long results into numbered chunks under the Telegram limit", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    const { runRepl } = await loadRepl();

    await runRepl({ ...baseInput, code: `"x".repeat(9000)` });

    expect(sendMessage.mock.calls.length).toBeGreaterThan(1);
    const texts = sendMessage.mock.calls.map((call) => call[0].text);
    for (const text of texts) {
      expect(text.length).toBeLessThanOrEqual(4096);
    }
    expect(texts[0]).toContain("[part 1/");
    expect(texts.map((text) => text.replace(/^\[part \d+\/\d+\]\s*/u, "")).join("")).toContain(
      "x".repeat(9000),
    );
  });

  it("marks truncation when results exceed 20 messages", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    const { runRepl } = await loadRepl();

    await runRepl({ ...baseInput, code: `"y".repeat(200000)` });

    expect(sendMessage).toHaveBeenCalledTimes(20);
    for (const text of sendMessage.mock.calls.map((call) => call[0].text)) {
      expect(text.length).toBeLessThanOrEqual(4096);
    }
    expect(sendMessage.mock.calls.at(-1)?.[0].text).toContain("[details truncated]");
  });

  it("replies concisely to the origin chat and reports full error details to admin", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    const { runRepl } = await loadRepl();

    await runRepl({ ...baseInput, code: `throw new Error("boom")` });

    const messages = sendMessage.mock.calls.map((call) => call[0]);
    expect(messages.some((m) => m.chat_id === 7 && m.text.includes("boom"))).toBe(true);
    expect(
      messages.some(
        (m) => m.chat_id === 42 && m.text.includes("[bot error]") && m.text.includes("boom"),
      ),
    ).toBe(true);
  });

  it("reports result delivery failures to admin", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockRejectedValue(new Error("telegram down"));
    const { runRepl } = await loadRepl();

    await runRepl({ ...baseInput, code: `"hello"` });

    const texts = sendMessage.mock.calls.map((call) => call[0].text);
    expect(texts.some((text) => text.includes("[bot error]"))).toBe(true);
    expect(texts.some((text) => text.includes("telegram down"))).toBe(true);
  });
});

const loadHandler = async (adminChatId = "42") => {
  vi.resetModules();
  vi.stubEnv("TSDOWN_ADMIN_CHAT_ID", adminChatId);
  return import("../../src/bot/handlers/message.js");
};

describe("bot admin repl — /repl command", () => {
  it("authorizes by from.id in group chats and delivers results to admin chat", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    getMe.mockReset().mockResolvedValue({ username: "bot" });
    const handleMessage = (await loadHandler()).default;

    await handleMessage({
      chat: { id: -100, type: "supergroup" },
      from: { id: 42 },
      text: "/repl await api.getMe()",
    });

    expect(getMe).toHaveBeenCalledTimes(1);
    const messages = sendMessage.mock.calls.map((call) => call[0]);
    expect(messages.every((m) => m.chat_id === 42)).toBe(true);
    expect(messages.some((m) => m.text.includes('"username": "bot"'))).toBe(true);
  });

  it("replies with a permission error and does not execute for non-admin", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    getMe.mockReset();
    const handleMessage = (await loadHandler()).default;

    await handleMessage({
      chat: { id: -100, type: "supergroup" },
      from: { id: 7 },
      text: "/repl await api.getMe()",
    });

    expect(getMe).not.toHaveBeenCalled();
    expect(sendMessage.mock.calls[0][0]).toStrictEqual({
      chat_id: -100,
      text: "❌ 无权限使用 /repl。",
    });
  });

  it("accepts /repl code longer than the 1000-character AI body limit", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    const handleMessage = (await loadHandler()).default;

    await handleMessage({
      chat: { id: 42, type: "private" },
      from: { id: 42 },
      text: `/repl ${" ".repeat(1200)}1 + 1`,
    });

    expect(sendMessage.mock.calls[0][0]).toStrictEqual({ chat_id: 42, text: "[repl] 2" });
  });

  it("denies /repl when admin chat id is not configured", async () => {
    expect.hasAssertions();
    sendMessage.mockReset().mockResolvedValue({});
    getMe.mockReset();
    const handleMessage = (await loadHandler("not-a-number")).default;

    await handleMessage({
      chat: { id: 7, type: "private" },
      from: { id: 7 },
      text: "/repl await api.getMe()",
    });

    expect(getMe).not.toHaveBeenCalled();
    expect(sendMessage.mock.calls[0][0]).toStrictEqual({
      chat_id: 7,
      text: "❌ 无权限使用 /repl。",
    });
  });
});
