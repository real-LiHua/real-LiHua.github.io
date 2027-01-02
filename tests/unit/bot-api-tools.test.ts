import { beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  api: {
    getChat: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    getChatAdministrators: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    getChatMember: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    getChatMemberCount: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    sendMessage: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  },
  generateText: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  logAIMessages: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  notifyError: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  loadEffectiveMcpServers: vi.fn<(...args: unknown[]) => Promise<unknown[]>>(),
  resolveMcpToolsForServers: vi.fn<(...args: unknown[]) => Promise<unknown[]>>(),
}));

vi.mock("sdk", () => ({
  api: mocks.api,
  cache: {},
  db: {
    insert: () => ({ values: () => ({ run: async () => {} }) }),
    select: () => ({ from: () => ({ where: () => ({ get: async () => undefined }) }) }),
  },
}));
vi.mock("sdk/db", () => ({ and: (...args: unknown[]) => args, eq: (...args: unknown[]) => args }));
vi.mock("@xsai/text", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@xsai/text")>()),
  generateText: mocks.generateText,
}));
vi.mock("@xsai/text-chat", () => ({ chat: () => ({}) }));
vi.mock("../../src/bot/schema.js", () => ({ aiConversations: {}, mcpServers: {} }));
vi.mock("../../src/bot/lib/notify-error.js", () => ({ notifyError: mocks.notifyError }));
vi.mock("../../src/bot/lib/polyfills.js", () => ({}));
vi.mock("../../src/bot/lib/admin-log.js", () => ({ logAIMessages: mocks.logAIMessages }));
vi.mock("../../src/bot/lib/mcp/tools.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/bot/lib/mcp/tools.js")>()),
  loadEffectiveMcpServers: mocks.loadEffectiveMcpServers,
  resolveMcpToolsForServers: mocks.resolveMcpToolsForServers,
}));

import type { AiTurnInput } from "../../src/bot/lib/ai.js";
import { resolveBotApiTools } from "../../src/bot/lib/bot-api/tools.js";

let handleAiTurn: (input: AiTurnInput) => Promise<void>;
beforeAll(async () => {
  vi.stubEnv("TSDOWN_OPENAI_API_KEY", "test");
  ({ handleAiTurn } = await import("../../src/bot/lib/ai.js"));
});

const EXPECTED_NAMES = [
  "bot_api__get_chat",
  "bot_api__get_chat_member_count",
  "bot_api__get_chat_member",
  "bot_api__get_chat_administrators",
];

const EXPECTED_BUILTIN_NAMES = [...EXPECTED_NAMES, "vfs_bash", "vfs_write_file"];

const findTool = (name: string) => {
  const match = resolveBotApiTools({ chatId: 100 }).find((candidate) => candidate.name === name);
  if (!match) {
    throw new Error(`Missing tool: ${name}`);
  }
  return match;
};

describe("bot API tools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("TSDOWN_OPENAI_API_KEY", "test");
    mocks.api.sendMessage.mockResolvedValue({ message_id: 1 });
    mocks.generateText.mockResolvedValue({ text: "ok" });
    mocks.logAIMessages.mockResolvedValue(undefined);
    mocks.notifyError.mockResolvedValue(undefined);
    mocks.loadEffectiveMcpServers.mockResolvedValue([]);
    mocks.resolveMcpToolsForServers.mockResolvedValue([]);
  });

  it("exposes exactly four read-only tools with static schemas", () => {
    const tools = resolveBotApiTools({ chatId: 100 });
    expect(tools.map((candidate) => candidate.name)).toStrictEqual(EXPECTED_NAMES);
    for (const candidate of tools) {
      const properties = (candidate.inputSchema as { schema?: { properties?: unknown } }).schema
        ?.properties;
      expect(properties).not.toHaveProperty("chat_id");
      expect(properties).not.toHaveProperty("message_thread_id");
    }
    expect(
      (findTool("bot_api__get_chat_member").inputSchema as { schema?: { properties?: unknown } })
        .schema?.properties,
    ).toHaveProperty("user_id");
  });

  it("pins chat_id to trusted context and ignores model-supplied chat_id", async () => {
    mocks.api.getChat.mockResolvedValue({ id: 100, title: "Test", type: "supergroup" });
    const result = await findTool("bot_api__get_chat").execute({ chat_id: -100999 });
    expect(mocks.api.getChat).toHaveBeenCalledExactlyOnceWith({ chat_id: 100 });
    expect(JSON.parse(String(result))).toStrictEqual({
      id: 100,
      type: "supergroup",
      title: "Test",
    });
  });

  it("projects member status and validates user_id", async () => {
    const memberTool = findTool("bot_api__get_chat_member");
    expect(await memberTool.execute({ user_id: "not-a-number" })).toContain("Invalid user_id");
    expect(mocks.api.getChatMember).not.toHaveBeenCalled();

    mocks.api.getChatMember.mockResolvedValue({
      custom_title: "Owner",
      status: "administrator",
      user: { first_name: "A", id: 7, phone_number: "+123" },
    });
    const result = await memberTool.execute({ chat_id: -100999, user_id: 7 });
    expect(mocks.api.getChatMember).toHaveBeenCalledExactlyOnceWith({ chat_id: 100, user_id: 7 });
    expect(JSON.parse(String(result))).toStrictEqual({ status: "administrator" });
  });

  it("caps administrators at 20 and removes sensitive fields", async () => {
    mocks.api.getChatAdministrators.mockResolvedValue(
      Array.from({ length: 25 }, (_unused, index) => ({
        custom_title: "Boss",
        status: "administrator",
        user: { id: index + 1, phone_number: "+123" },
      })),
    );
    const result = String(await findTool("bot_api__get_chat_administrators").execute({}));
    const parsed = JSON.parse(result) as { administrators: Record<string, unknown>[] };
    expect(mocks.api.getChatAdministrators).toHaveBeenCalledExactlyOnceWith({ chat_id: 100 });
    expect(parsed.administrators).toHaveLength(20);
    expect(result).not.toContain("phone_number");
    expect(result).not.toContain("custom_title");
    expect(result.length).toBeLessThanOrEqual(8000);
  });

  it("returns compact Bot API errors without notifying admin", async () => {
    const error = Object.assign(new Error("Forbidden"), { code: 403, description: "Forbidden" });
    mocks.api.getChatMemberCount.mockRejectedValue(error);
    const result = await findTool("bot_api__get_chat_member_count").execute({});
    expect(result).toBe("Bot API 403: Forbidden");
    expect(mocks.notifyError).not.toHaveBeenCalled();
  });

  it("reports unexpected errors and returns a generic unavailable message", async () => {
    mocks.api.getChatMemberCount.mockRejectedValue(new Error("boom"));
    const result = await findTool("bot_api__get_chat_member_count").execute({});
    expect(result).toBe("Bot API tool unavailable");
    expect(mocks.notifyError).toHaveBeenCalledWith("lib/bot-api-tools", expect.any(Error));
  });

  it("keeps built-in tools first and unique under saturated MCP configuration", async () => {
    mocks.loadEffectiveMcpServers.mockResolvedValue([{ id: 1 }]);
    mocks.resolveMcpToolsForServers.mockResolvedValue(
      Array.from({ length: 32 }, (_unused, index) => ({
        exposedName: `mcp__personal__demo__tool_${index}`,
        server: { id: 1 },
        tool: {
          description: "mcp tool",
          inputSchema: { properties: {}, type: "object" },
          name: `tool_${index}`,
        },
      })),
    );
    await handleAiTurn({
      chatId: 100,
      chatType: "group",
      history: [],
      messageThreadId: 9,
      messages: [{ content: "hi", role: "user" }],
      tgUserId: 7,
    });
    const options = mocks.generateText.mock.calls[0]?.[1] as { tools?: { name: string }[] };
    const names = options.tools?.map((candidate) => candidate.name) ?? [];
    expect(names.slice(0, 6)).toStrictEqual(EXPECTED_BUILTIN_NAMES);
    expect(names).toHaveLength(32);
    expect(new Set(names).size).toBe(32);
  });

  it("still exposes built-in tools when no MCP tools resolve", async () => {
    await handleAiTurn({
      chatId: 100,
      chatType: "private",
      history: [],
      messages: [{ content: "hi", role: "user" }],
      tgUserId: 7,
    });
    const options = mocks.generateText.mock.calls[0]?.[1] as { tools?: { name: string }[] };
    expect(options.tools?.map((candidate) => candidate.name)).toStrictEqual(EXPECTED_BUILTIN_NAMES);
    expect(mocks.api.sendMessage).toHaveBeenCalledWith({ chat_id: 100, text: "ok" });
  });
});
