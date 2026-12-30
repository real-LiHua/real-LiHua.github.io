import { describe, expect, it, vi } from "vite-plus/test";

const allRows: any[] = [];
vi.mock(import("sdk"), () => ({
  api: {},
  cache: {
    get: vi.fn<() => Promise<unknown>>(async () => null),
    set: vi.fn<() => Promise<boolean>>(async () => true),
  },
  db: {
    select: vi.fn<() => unknown>(() => ({
      from: () => ({
        where: () => ({ all: async () => allRows }),
      }),
    })),
  },
  fetch: vi.fn<() => Promise<unknown>>(),
}));
vi.mock(import("sdk/db"), () => ({
  and: (...args: unknown[]) => args,
  eq: (...args: unknown[]) => args,
}));
vi.mock(import("../../src/bot/schema.js"), () => ({ mcpServers: {} }));

import { loadEffectiveMcpServers } from "../../src/bot/lib/mcp/tools.js";

describe("mcp scope resolution", () => {
  it("loads personal servers for private chat", async () => {
    allRows.length = 0;
    allRows.push({
      allowToolsJson: '["echo"]',
      createdAt: 0,
      createdBy: 1,
      enabled: 1,
      headersJson: null,
      id: 1,
      name: "p",
      scopeId: 10,
      scopeType: "personal",
      timeoutMs: 8000,
      updatedAt: 0,
      url: "https://a",
    });
    const servers = await loadEffectiveMcpServers({
      chatId: 10,
      chatType: "private",
      tgUserId: 10,
    });
    expect(servers).toHaveLength(1);
    expect(servers[0].scopeType).toBe("personal");
  });
});
