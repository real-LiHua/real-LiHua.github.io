export type McpScopeType = "personal" | "group";

export interface McpScope {
  scopeType: McpScopeType;
  scopeId: number;
}

export interface McpServerConfig extends McpScope {
  id: number;
  name: string;
  url: string;
  enabled: boolean;
  headers: Record<string, string>;
  allowTools: string[] | "*";
  timeoutMs: number;
  createdBy: number;
  createdAt: number;
  updatedAt: number;
}

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpToolCallResult {
  content?: unknown;
  isError?: boolean;
  structuredContent?: unknown;
  toolResult?: unknown;
}

export interface ResolvedMcpTool {
  exposedName: string;
  server: McpServerConfig;
  tool: McpTool;
}

export interface McpListToolsResult {
  tools: McpTool[];
  sessionId?: string;
}

export interface McpCallResult {
  text: string;
  isError: boolean;
}
