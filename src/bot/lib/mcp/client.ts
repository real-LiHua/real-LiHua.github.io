import { cache, fetch } from "sdk";

import type {
  McpCallResult,
  McpListToolsResult,
  McpServerConfig,
  McpTool,
  McpToolCallResult,
} from "./types.js";

const MCP_PROTOCOL_VERSION = "2025-06-18";
const SESSION_TTL_SECONDS = 300;
const DISCOVERY_COOLDOWN_SECONDS = 60;
const MAX_RESULT_CHARS = 8000;
// Only retry read-only/initialization requests; retrying tools/call can duplicate side effects.
const RETRYABLE_METHODS = new Set(["initialize", "tools/list"]);
const TRANSIENT_FETCH_RE = /fetch: request failed|failed to fetch/iu;

const sessionCacheKey = (server: McpServerConfig): string => `mcp:session:${server.id}`;
const discoveryCooldownKey = (server: McpServerConfig): string =>
  `mcp:discovery-cooldown:${server.id}`;

export const isMcpDiscoveryCoolingDown = async (server: McpServerConfig): Promise<boolean> =>
  Boolean(await cache.get<string>(discoveryCooldownKey(server)));

export const markMcpDiscoveryFailed = async (server: McpServerConfig): Promise<void> => {
  await cache.set(discoveryCooldownKey(server), "1", { ttl: DISCOVERY_COOLDOWN_SECONDS });
};

export const clearMcpDiscoveryCooldown = async (server: McpServerConfig): Promise<void> => {
  try {
    if (await isMcpDiscoveryCoolingDown(server)) {
      await cache.set(discoveryCooldownKey(server), "", { ttl: 1 });
    }
  } catch (error) {
    void error;
  }
};

const asObject = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const normalizeContent = (value: unknown): string => {
  if (typeof value === "string") {
    return value;
  }
  if (value == null) {
    return "";
  }
  try {
    return JSON.stringify(value);
  } catch (error) {
    void error;
    return String(value);
  }
};

export const truncateToolResult = (value: string, maxChars = MAX_RESULT_CHARS): string => {
  if (value.length <= maxChars) {
    return value;
  }
  return `${value.slice(0, maxChars)}\n[truncated]`;
};

const redactSecrets = (text: string, server: McpServerConfig): string => {
  let out = text;
  for (const secret of Object.values(server.headers)) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join("[REDACTED]");
    }
  }
  return out;
};

class McpHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "McpHttpError";
    this.status = status;
  }
}

const withTimeout = async <T>(work: Promise<T>, _timeoutMs: number): Promise<T> =>
  // Tgcloud runtime has no timers; rely on platform/network behavior and bounded result sizes.
  await work;

const parseSseJson = (text: string): unknown => {
  // Minimal support for servers that answer Streamable HTTP POST as SSE.
  const lines = text.split(/\r?\n/);
  const dataLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  if (dataLines.length === 0) {
    return null;
  }
  // Last data event is typically the JSON-RPC response.
  for (let i = dataLines.length - 1; i >= 0; i -= 1) {
    const chunk = dataLines[i];
    if (!chunk || chunk === "[DONE]") {
      continue;
    }
    try {
      return JSON.parse(chunk) as unknown;
    } catch (error) {
      void error;
      // Continue
    }
  }
  return null;
};

const parseResponseBody = async (response: {
  headers: { get: (name: string) => string | null };
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}): Promise<unknown> => {
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("text/event-stream")) {
    const text = await response.text();
    return parseSseJson(text);
  }
  const text = await response.text();
  if (text.trim() === "") {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    void error;
    return parseSseJson(text);
  }
};

const postJsonRpcOnce = async (
  server: McpServerConfig,
  body: Record<string, unknown>,
  sessionId?: string,
): Promise<{ payload: unknown; sessionId?: string; status: number }> => {
  const headers: Record<string, string> = {
    accept: "application/json, text/event-stream",
    "content-type": "application/json",
    "mcp-protocol-version": MCP_PROTOCOL_VERSION,
    ...server.headers,
  };
  if (sessionId) {
    headers["mcp-session-id"] = sessionId;
  }
  const response = await withTimeout(
    fetch(server.url, {
      body: JSON.stringify(body),
      headers,
      method: "POST",
    }),
    server.timeoutMs,
  );
  const nextSessionId = response.headers.get("mcp-session-id") ?? sessionId;
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new McpHttpError(
      response.status,
      redactSecrets(text || `HTTP ${response.status}`, server),
    );
  }
  const payload = await parseResponseBody(response);
  return { payload, sessionId: nextSessionId, status: response.status };
};

const postJsonRpc = async (
  server: McpServerConfig,
  body: Record<string, unknown>,
  sessionId?: string,
): Promise<{ payload: unknown; sessionId?: string; status: number }> => {
  try {
    return await postJsonRpcOnce(server, body, sessionId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (RETRYABLE_METHODS.has(String(body.method)) && TRANSIENT_FETCH_RE.test(message)) {
      return await postJsonRpcOnce(server, body, sessionId);
    }
    throw error;
  }
};

const asRpcResult = (payload: unknown): Record<string, unknown> => {
  const obj = asObject(payload);
  if (!obj) {
    throw new Error("MCP_INVALID_RESPONSE");
  }
  if (obj.error) {
    const err = asObject(obj.error);
    const message = typeof err?.message === "string" ? err.message : "MCP_ERROR";
    throw new Error(message);
  }
  const result = asObject(obj.result);
  if (!result) {
    // Notifications or empty result
    return {};
  }
  return result;
};

const ensureInitialized = async (
  server: McpServerConfig,
  force = false,
): Promise<string | undefined> => {
  const cached = force ? null : await cache.get<string>(sessionCacheKey(server));
  if (cached) {
    return cached;
  }
  const init = await postJsonRpc(server, {
    id: 1,
    jsonrpc: "2.0",
    method: "initialize",
    params: {
      capabilities: {},
      clientInfo: { name: "real-lihua-bot", version: "1.0.0" },
      protocolVersion: MCP_PROTOCOL_VERSION,
    },
  });
  asRpcResult(init.payload);
  // Best-effort notification; some servers don't require/return content.
  try {
    await postJsonRpc(
      server,
      { jsonrpc: "2.0", method: "notifications/initialized", params: {} },
      init.sessionId,
    );
  } catch (error) {
    void error;
    // Ignore
  }
  if (init.sessionId) {
    await cache.set(sessionCacheKey(server), init.sessionId, { ttl: SESSION_TTL_SECONDS });
  }
  return init.sessionId;
};

const withSessionRetry = async <T>(
  server: McpServerConfig,
  fn: (sessionId?: string) => Promise<T>,
): Promise<T> => {
  const sessionId = await ensureInitialized(server);
  try {
    return await fn(sessionId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (sessionId && /session|404|410|401/i.test(message)) {
      await cache.set(sessionCacheKey(server), "", { ttl: 1 });
      const fresh = await ensureInitialized(server, true);
      return await fn(fresh);
    }
    throw error;
  }
};

export const listMcpTools = async (server: McpServerConfig): Promise<McpListToolsResult> =>
  await withSessionRetry(server, async (sessionId) => {
    const out: McpTool[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 10; i += 1) {
      const response = await postJsonRpc(
        server,
        {
          id: 2 + i,
          jsonrpc: "2.0",
          method: "tools/list",
          params: cursor ? { cursor } : {},
        },
        sessionId,
      );
      const result = asRpcResult(response.payload);
      const tools = Array.isArray(result.tools) ? result.tools : [];
      for (const item of tools) {
        const obj = asObject(item);
        if (!obj || typeof obj.name !== "string") {
          continue;
        }
        out.push({
          description: typeof obj.description === "string" ? obj.description : undefined,
          inputSchema: asObject(obj.inputSchema) ?? undefined,
          name: obj.name,
        });
      }
      cursor =
        typeof result.nextCursor === "string" && result.nextCursor ? result.nextCursor : undefined;
      if (!cursor) {
        break;
      }
    }
    await clearMcpDiscoveryCooldown(server);
    return { sessionId, tools: out };
  });

const formatToolCallResult = (result: Record<string, unknown>): McpCallResult => {
  const isError = result.isError === true;
  const { content } = result;
  let text = "";
  if (result.structuredContent !== undefined) {
    text = normalizeContent(result.structuredContent);
  } else if (Array.isArray(content)) {
    text = content
      .map((part) => {
        const obj = asObject(part);
        if (!obj) {
          return normalizeContent(part);
        }
        if (obj.type === "text" && typeof obj.text === "string") {
          return obj.text;
        }
        return normalizeContent(obj);
      })
      .join("\n");
  } else if (typeof content === "string") {
    text = content;
  } else if (result.toolResult === undefined) {
    text = normalizeContent(result);
  } else {
    text = normalizeContent(result.toolResult);
  }
  return { isError, text: truncateToolResult(text) };
};

export const callMcpTool = async (
  server: McpServerConfig,
  toolName: string,
  args: unknown,
): Promise<McpCallResult> =>
  await withSessionRetry(server, async (sessionId) => {
    const response = await postJsonRpc(
      server,
      {
        id: Date.now(),
        jsonrpc: "2.0",
        method: "tools/call",
        params: {
          arguments: asObject(args) ?? {},
          name: toolName,
        },
      },
      sessionId,
    );
    const result = asRpcResult(response.payload) as unknown as McpToolCallResult &
      Record<string, unknown>;
    await clearMcpDiscoveryCooldown(server);
    return formatToolCallResult(result);
  });

export const safeMcpError = (error: unknown, server: McpServerConfig): string => {
  const message = error instanceof Error ? error.message : String(error);
  return redactSecrets(message, server).slice(0, 500);
};
