import { db } from "sdk";
import { and, eq } from "sdk/db";

import { mcpServers } from "../../schema.js";
import type { McpScope, McpScopeType, McpServerConfig } from "./types.js";

const MAX_TIMEOUT_MS = 15_000;
const MIN_TIMEOUT_MS = 1000;
const DEFAULT_TIMEOUT_MS = 8000;

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

const asObject = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const normalizeName = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }
  const name = value.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(name)) {
    return null;
  }
  return name;
};

export const normalizeMcpName = normalizeName;

export const normalizeMcpUrl = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }
  const raw = value.trim();
  if (raw === "") {
    return null;
  }
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return null;
    }
    return url.toString();
  } catch (error) {
    void error;
    return null;
  }
};

export const parseHeadersJson = (value: unknown): Record<string, string> => {
  if (typeof value !== "string" || value.trim() === "") {
    return {};
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    const obj = asObject(parsed);
    if (!obj) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [key, v] of Object.entries(obj)) {
      if (typeof v !== "string") {
        continue;
      }
      out[key] = v;
    }
    return out;
  } catch (error) {
    void error;
    return {};
  }
};

export const parseAllowToolsJson = (value: unknown): string[] | "*" => {
  if (typeof value !== "string" || value.trim() === "") {
    return [];
  }
  // Default deny
  try {
    const parsed = JSON.parse(value) as unknown;
    if (parsed === "*") {
      return "*";
    }
    if (!Array.isArray(parsed)) {
      return [];
    }
    const out = parsed
      .filter((v): v is string => typeof v === "string" && v.trim() !== "")
      .map((v) => v.trim());
    return [...new Set(out)];
  } catch (error) {
    void error;
    return [];
  }
};

export const serializeAllowTools = (value: string[] | "*"): string => JSON.stringify(value);
export const serializeHeaders = (value: Record<string, string>): string => JSON.stringify(value);

const normalizeTimeoutMs = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    return DEFAULT_TIMEOUT_MS;
  }
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, value));
};

const rowToConfig = (row: Record<string, unknown>): McpServerConfig => ({
  allowTools: parseAllowToolsJson(row.allowToolsJson),
  createdAt: Number(row.createdAt ?? 0),
  createdBy: Number(row.createdBy ?? 0),
  enabled: row.enabled === 1 || row.enabled === true,
  headers: parseHeadersJson(row.headersJson),
  id: Number(row.id),
  name: String(row.name),
  scopeId: Number(row.scopeId),
  scopeType: (row.scopeType === "group" ? "group" : "personal") as McpScopeType,
  timeoutMs: normalizeTimeoutMs(row.timeoutMs),
  updatedAt: Number(row.updatedAt ?? 0),
  url: String(row.url),
});

const scopeWhere = (scope: McpScope) =>
  and(eq(mcpServers.scopeType, scope.scopeType), eq(mcpServers.scopeId, scope.scopeId));

export const listMcpServers = async (scope: McpScope): Promise<McpServerConfig[]> => {
  const rows = await db
    .select({
      allowToolsJson: mcpServers.allowToolsJson,
      createdAt: mcpServers.createdAt,
      createdBy: mcpServers.createdBy,
      enabled: mcpServers.enabled,
      headersJson: mcpServers.headersJson,
      id: mcpServers.id,
      name: mcpServers.name,
      scopeId: mcpServers.scopeId,
      scopeType: mcpServers.scopeType,
      timeoutMs: mcpServers.timeoutMs,
      updatedAt: mcpServers.updatedAt,
      url: mcpServers.url,
    })
    .from(mcpServers)
    .where(scopeWhere(scope))
    .all();
  return rows.map((row) => rowToConfig(row as unknown as Record<string, unknown>));
};

export const listEnabledMcpServers = async (scope: McpScope): Promise<McpServerConfig[]> =>
  (await listMcpServers(scope)).filter((s) => s.enabled);

export const getMcpServerByName = async (
  scope: McpScope,
  name: string,
): Promise<McpServerConfig | null> => {
  const normalized = normalizeName(name);
  if (!normalized) {
    return null;
  }
  const rows = await listMcpServers(scope);
  return rows.find((row) => row.name === normalized) ?? null;
};

export const createMcpServer = async (input: {
  scope: McpScope;
  name: string;
  url: string;
  createdBy: number;
}): Promise<McpServerConfig> => {
  const name = normalizeName(input.name);
  const url = normalizeMcpUrl(input.url);
  if (!name) {
    throw new Error("INVALID_NAME");
  }
  if (!url) {
    throw new Error("INVALID_URL");
  }
  const existing = await getMcpServerByName(input.scope, name);
  if (existing) {
    throw new Error("ALREADY_EXISTS");
  }
  const now = nowSeconds();
  await db
    .insert(mcpServers)
    .values({
      allowToolsJson: JSON.stringify([]),
      createdAt: now,
      createdBy: input.createdBy,
      enabled: 0,
      headersJson: null,
      name,
      scopeId: input.scope.scopeId,
      scopeType: input.scope.scopeType,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      updatedAt: now,
      url,
    })
    .run();
  const created = await getMcpServerByName(input.scope, name);
  if (!created) {
    throw new Error("CREATE_FAILED");
  }
  return created;
};

export const setMcpServerEnabled = async (
  scope: McpScope,
  name: string,
  enabled: boolean,
): Promise<boolean> => {
  const server = await getMcpServerByName(scope, name);
  if (!server) {
    return false;
  }
  await db
    .update(mcpServers)
    .set({ enabled: enabled ? 1 : 0, updatedAt: nowSeconds() })
    .where(eq(mcpServers.id, server.id))
    .run();
  return true;
};

export const removeMcpServer = async (scope: McpScope, name: string): Promise<boolean> => {
  const server = await getMcpServerByName(scope, name);
  if (!server) {
    return false;
  }
  await db.delete(mcpServers).where(eq(mcpServers.id, server.id)).run();
  return true;
};

export const setMcpServerAllowTools = async (
  scope: McpScope,
  name: string,
  allowTools: string[] | "*",
): Promise<boolean> => {
  const server = await getMcpServerByName(scope, name);
  if (!server) {
    return false;
  }
  await db
    .update(mcpServers)
    .set({ allowToolsJson: serializeAllowTools(allowTools), updatedAt: nowSeconds() })
    .where(eq(mcpServers.id, server.id))
    .run();
  return true;
};

export const setMcpServerHeader = async (
  scope: McpScope,
  name: string,
  headerName: string,
  headerValue: string | null,
): Promise<boolean> => {
  const server = await getMcpServerByName(scope, name);
  if (!server) {
    return false;
  }
  const key = headerName.trim();
  if (!key) {
    throw new Error("INVALID_HEADER");
  }
  const headers = { ...server.headers };
  if (headerValue === null) {
    delete headers[key];
  } else {
    headers[key] = headerValue;
  }
  await db
    .update(mcpServers)
    .set({
      headersJson: Object.keys(headers).length > 0 ? serializeHeaders(headers) : null,
      updatedAt: nowSeconds(),
    })
    .where(eq(mcpServers.id, server.id))
    .run();
  return true;
};

export const isToolAllowed = (server: McpServerConfig, toolName: string): boolean => {
  if (server.allowTools === "*") {
    return true;
  }
  return server.allowTools.includes(toolName);
};

export const redactConfigForDisplay = (server: McpServerConfig): string => {
  const allow =
    server.allowTools === "*"
      ? "*"
      : server.allowTools.length > 0
        ? server.allowTools.join(",")
        : "(none)";
  const headers =
    Object.keys(server.headers).length > 0
      ? `${Object.keys(server.headers).length} header(s)`
      : "no headers";
  return `${server.name} [${server.scopeType}] ${server.enabled ? "enabled" : "disabled"} ${server.url} allow=${allow} ${headers} timeout=${server.timeoutMs}ms`;
};
