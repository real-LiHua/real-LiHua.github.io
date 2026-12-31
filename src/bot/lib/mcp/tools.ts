import { tool } from "@xsai/text";

import {
  callMcpTool,
  isMcpDiscoveryCoolingDown,
  listMcpTools,
  markMcpDiscoveryFailed,
  safeMcpError,
  truncateToolResult,
} from "./client.js";
import { isToolAllowed, listEnabledMcpServers } from "./config.js";
import type { McpServerConfig, McpScope, ResolvedMcpTool } from "./types.js";

export const MAX_TOOLS_PER_TURN = 32;
const MAX_TOOL_RESULT_CHARS = 8000;

const sanitize = (value: string): string =>
  value.replaceAll(/[^A-Za-z0-9_-]/gu, "_").slice(0, 40) || "tool";

export const makeExposedToolName = (server: McpServerConfig, toolName: string): string =>
  `mcp__${server.scopeType}__${sanitize(server.name)}__${sanitize(toolName)}`;

export const dedupeResolvedTools = (tools: ResolvedMcpTool[]): ResolvedMcpTool[] => {
  const seen = new Set<string>();
  const out: ResolvedMcpTool[] = [];
  for (const item of tools) {
    const key = `${item.server.url}::${item.tool.name}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
      if (out.length >= MAX_TOOLS_PER_TURN) {
        break;
      }
    }
  }
  return out;
};

const discoverToolsForServer = async (server: McpServerConfig): Promise<ResolvedMcpTool[]> => {
  if (await isMcpDiscoveryCoolingDown(server)) {
    return [];
  }
  try {
    const listed = await listMcpTools(server);
    return listed.tools
      .filter((mcpTool) => isToolAllowed(server, mcpTool.name))
      .map((mcpTool) => ({
        exposedName: makeExposedToolName(server, mcpTool.name),
        server,
        tool: mcpTool,
      }));
  } catch (error) {
    void error;
    // One server failure is isolated; other servers still expose tools.
    try {
      await markMcpDiscoveryFailed(server);
    } catch (cacheError) {
      void cacheError;
    }
    throw new Error(`MCP_DISCOVERY_FAILED:${server.name}`, { cause: error });
  }
};

export async function resolveMcpToolsForServers(
  servers: McpServerConfig[],
): Promise<ResolvedMcpTool[]> {
  const resolved: ResolvedMcpTool[] = [];
  for (const server of servers) {
    resolved.push(...(await discoverToolsForServer(server)));
  }
  return dedupeResolvedTools(resolved);
}

export async function loadEffectiveMcpServers(input: {
  chatType: string;
  chatId: number;
  tgUserId: number;
}): Promise<McpServerConfig[]> {
  const personal: McpScope = { scopeId: input.tgUserId, scopeType: "personal" };
  const personalServers = await listEnabledMcpServers(personal);
  if (input.chatType === "private") {
    return personalServers;
  }
  if (input.chatType === "group" || input.chatType === "supergroup") {
    const groupServers = await listEnabledMcpServers({ scopeId: input.chatId, scopeType: "group" });
    // Group + personal, dedupe by server id/name not needed; tool dedupe happens later. Keep both.
    const byId = new Map<number, McpServerConfig>();
    for (const server of [...groupServers, ...personalServers]) {
      byId.set(server.id, server);
    }
    return [...byId.values()];
  }
  return [];
}

export const buildXsaiTools = (resolved: ResolvedMcpTool[]) =>
  resolved.map((item) =>
    tool({
      description: `[MCP ${item.server.scopeType}:${item.server.name}] ${item.tool.description ?? item.tool.name}`,
      execute: async (input: unknown) => {
        try {
          const result = await callMcpTool(item.server, item.tool.name, input);
          const text = truncateToolResult(result.text, MAX_TOOL_RESULT_CHARS);
          return result.isError ? `MCP tool error: ${text}` : text;
        } catch (error) {
          return `MCP tool error: ${safeMcpError(error, item.server)}`;
        }
      },
      inputSchema: (item.tool.inputSchema ?? { properties: {}, type: "object" }) as any,
      name: item.exposedName,
    }),
  );
