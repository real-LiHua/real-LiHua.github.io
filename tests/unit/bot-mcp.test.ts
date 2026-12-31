import { describe, expect, it, vi } from "vite-plus/test";

const cacheStore = new Map<string, unknown>();
vi.mock("sdk", () => ({
  api: {},
  cache: {
    get: vi.fn<(key: string) => Promise<unknown>>(async (key) =>
      cacheStore.has(key) ? cacheStore.get(key) : null,
    ),
    set: vi.fn<(key: string, value: unknown) => Promise<boolean>>(async (key, value) => {
      cacheStore.set(key, value);
      return true;
    }),
  },
  db: {
    delete: vi.fn<() => unknown>(() => ({ where: () => ({ run: async () => {} }) })),
    insert: vi.fn<() => unknown>(() => ({ values: () => ({ run: async () => {} }) })),
    select: vi.fn<() => unknown>(() => ({
      from: () => ({ where: () => ({ all: async () => [], get: async () => {} }) }),
    })),
    update: vi.fn<() => unknown>(() => ({
      set: () => ({ where: () => ({ run: async () => {} }) }),
    })),
  },
  fetch: vi.fn<() => Promise<unknown>>(),
}));
vi.mock("sdk/db", () => ({
  and: (...args: unknown[]) => args,
  eq: (...args: unknown[]) => args,
}));
vi.mock("../../src/bot/schema.js", () => ({ mcpServers: {} }));

import { cache, fetch } from "sdk";

import { callMcpTool, listMcpTools } from "../../src/bot/lib/mcp/client.js";
import {
  isToolAllowed,
  parseAllowToolsJson,
  parseHeadersJson,
  redactConfigForDisplay,
} from "../../src/bot/lib/mcp/config.js";
import {
  buildXsaiTools,
  dedupeResolvedTools,
  makeExposedToolName,
  resolveMcpToolsForServers,
} from "../../src/bot/lib/mcp/tools.js";
import type { McpServerConfig } from "../../src/bot/lib/mcp/types.js";

const server: McpServerConfig = {
  allowTools: ["echo"],
  createdAt: 0,
  createdBy: 1,
  enabled: true,
  headers: { Authorization: "Bearer secret-token" },
  id: 1,
  name: "demo",
  scopeId: 100,
  scopeType: "personal",
  timeoutMs: 8000,
  updatedAt: 0,
  url: "https://mcp.example.com/mcp",
};

describe("mcp config helpers", () => {
  it("defaults to deny and parses allowlist/headers", () => {
    expect(parseAllowToolsJson("")).toEqual([]);
    expect(parseAllowToolsJson('["a","b"]')).toEqual(["a", "b"]);
    expect(parseAllowToolsJson('"*"')).toBe("*");
    expect(parseHeadersJson('{"A":"1","B":2}')).toEqual({ A: "1" });
  });

  it("redacts secrets from display", () => {
    const text = redactConfigForDisplay(server);
    expect(text).toContain("1 header(s)");
    expect(text).not.toContain("secret-token");
  });

  it("enforces allowlist", () => {
    expect(isToolAllowed(server, "echo")).toBe(true);
    expect(isToolAllowed(server, "other")).toBe(false);
    expect(isToolAllowed({ ...server, allowTools: "*" }, "other")).toBe(true);
  });
});

describe("mcp client", () => {
  it("lists and calls tools over JSON-RPC", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockReset();
    cacheStore.clear();
    vi.mocked(cache.get).mockClear();
    fetchMock
      .mockResolvedValueOnce({
        headers: { get: (key: string) => (key === "mcp-session-id" ? "s1" : null) },
        json: async () => ({}),
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({ id: 1, jsonrpc: "2.0", result: { protocolVersion: "2025-06-18" } }),
      } as never)
      .mockResolvedValueOnce({
        headers: { get: () => "s1" },
        json: async () => ({}),
        ok: true,
        status: 202,
        text: async () => "",
      } as never)
      .mockResolvedValueOnce({
        headers: { get: () => "s1" },
        json: async () => ({}),
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 2,
            jsonrpc: "2.0",
            result: { tools: [{ description: "Echo", name: "echo" }] },
          }),
      } as never)
      .mockResolvedValueOnce({
        headers: { get: () => "s1" },
        json: async () => ({}),
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 99,
            jsonrpc: "2.0",
            result: { content: [{ text: "hello", type: "text" }] },
          }),
      } as never);

    const listed = await listMcpTools(server);
    expect(listed.tools.map((tool) => tool.name)).toEqual(["echo"]);

    const called = await callMcpTool(server, "echo", { text: "hello" });
    expect(called.isError).toBe(false);
    expect(called.text).toContain("hello");
  });

  it("surfaces redacted errors", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockReset();
    cacheStore.clear();
    fetchMock.mockResolvedValueOnce({
      headers: { get: () => null },
      json: async () => ({}),
      ok: false,
      status: 500,
      text: async () => "boom Bearer secret-token",
    } as never);
    await expect(listMcpTools(server)).rejects.toThrow(/REDACTED/);
  });

  it("retries a transient fetch failure once during discovery", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockReset();
    cacheStore.clear();
    fetchMock
      .mockRejectedValueOnce(new Error("fetch: request failed"))
      .mockResolvedValueOnce({
        headers: { get: (key: string) => (key === "mcp-session-id" ? "s1" : null) },
        json: async () => ({}),
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({ id: 1, jsonrpc: "2.0", result: { protocolVersion: "2025-06-18" } }),
      } as never)
      .mockResolvedValueOnce({
        headers: { get: () => "s1" },
        json: async () => ({}),
        ok: true,
        status: 202,
        text: async () => "",
      } as never)
      .mockResolvedValueOnce({
        headers: { get: () => "s1" },
        json: async () => ({}),
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            id: 2,
            jsonrpc: "2.0",
            result: { tools: [{ name: "echo" }] },
          }),
      } as never);

    const listed = await listMcpTools(server);
    expect(listed.tools.map((tool) => tool.name)).toStrictEqual(["echo"]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("does not retry tools/call on a transport failure", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockReset();
    cacheStore.clear();
    cacheStore.set("mcp:session:1", "s1");
    fetchMock.mockRejectedValueOnce(new Error("fetch: request failed"));
    await expect(callMcpTool(server, "echo", {})).rejects.toThrow(/fetch: request failed/u);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("cools down discovery after a failed attempt", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockReset();
    cacheStore.clear();
    fetchMock.mockRejectedValue(new Error("fetch: request failed"));
    await expect(resolveMcpToolsForServers([server])).rejects.toThrow("MCP_DISCOVERY_FAILED:demo");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockClear();
    await expect(resolveMcpToolsForServers([server])).resolves.toStrictEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("clears discovery cooldown after a successful tool call", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockReset();
    cacheStore.clear();
    cacheStore.set("mcp:discovery-cooldown:1", "1");
    cacheStore.set("mcp:session:1", "s1");
    fetchMock.mockResolvedValueOnce({
      headers: { get: () => "s1" },
      json: async () => ({}),
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          id: 99,
          jsonrpc: "2.0",
          result: { content: [{ text: "hello", type: "text" }] },
        }),
    } as never);
    expect((await callMcpTool(server, "echo", {})).text).toContain("hello");

    fetchMock.mockReset().mockRejectedValue(new Error("fetch: request failed"));
    await expect(resolveMcpToolsForServers([server])).rejects.toThrow("MCP_DISCOVERY_FAILED:demo");
  });
});

describe("mcp tool mapping", () => {
  it("dedupes and namespaces tool names", () => {
    const resolved = dedupeResolvedTools([
      { exposedName: makeExposedToolName(server, "echo"), server, tool: { name: "echo" } },
      { exposedName: makeExposedToolName(server, "echo"), server, tool: { name: "echo" } },
    ]);
    expect(resolved).toHaveLength(1);
    expect(resolved[0].exposedName).toContain("mcp__personal__demo__echo");
  });

  it("builds xsai tools and redacts tool errors", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockReset();
    cacheStore.clear();
    fetchMock.mockRejectedValue(new Error("Authorization: Bearer secret-token"));
    const tools = buildXsaiTools([
      {
        exposedName: "mcp__personal__demo__echo",
        server,
        tool: { inputSchema: { type: "object" }, name: "echo" },
      },
    ]);
    const result = await (tools[0] as { execute: (input: unknown) => Promise<unknown> }).execute(
      {},
    );
    expect(String(result)).toContain("MCP tool error");
    expect(String(result)).not.toContain("secret-token");
  });
});
