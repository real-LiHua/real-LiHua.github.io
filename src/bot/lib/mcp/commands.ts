import { api } from "sdk";
import { notifyError } from "../notify-error.js";

import {
  createMcpServer,
  isToolAllowed,
  listEnabledMcpServers,
  listMcpServers,
  normalizeMcpName,
  normalizeMcpUrl,
  redactConfigForDisplay,
  removeMcpServer,
  setMcpServerAllowTools,
  setMcpServerEnabled,
  setMcpServerHeader,
} from "./config.js";
import { callMcpTool, listMcpTools, safeMcpError } from "./client.js";
import type { McpScopeType, McpServerConfig } from "./types.js";

const BOT_COMMAND_RE =
  /^\/(?<command>[a-z0-9_]+)(?:@(?<username>[A-Za-z0-9_]+))?(?:\s+(?<args>[\s\S]*))?$/iu;

const parseBotCommand = (
  text: string,
): { args: string; command: string } | { ignored: true } | null => {
  const match = BOT_COMMAND_RE.exec(text.trim());
  if (!match?.groups) {
    return null;
  }
  const username = match.groups.username?.toLowerCase();
  if (username && username !== "li_hua_bot") {
    return { ignored: true };
  }
  return {
    args: (match.groups.args ?? "").trim(),
    command: (match.groups.command ?? "").toLowerCase(),
  };
};

interface McpCommandContext {
  chatId: number;
  tgUserId: number;
}

interface McpScope {
  scopeType: McpScopeType;
  scopeId: number;
}

const MCP_HELP =
  "MCP 命令：\n" +
  "/mcp list [personal|group|personal:<id>|group:<id>]\n" +
  "/mcp add <personal|group> <name> <url>\n" +
  "/mcp remove <personal|group> <name>\n" +
  "/mcp enable <personal|group> <name>\n" +
  "/mcp disable <personal|group> <name>\n" +
  "/mcp allow <personal|group> <name> <tool1,tool2|*|none>\n" +
  "/mcp header <personal|group> <name> <Header-Name> <value|->\n" +
  "说明：仅远程 Streamable HTTP MCP；默认不暴露工具（需 allow）。";

const sendText = async (chatId: number, text: string, messageThreadId?: number): Promise<void> => {
  await api.sendMessage({
    chat_id: chatId,
    ...(typeof messageThreadId === "number" ? { message_thread_id: messageThreadId } : {}),
    text: text.slice(0, 4096),
  });
};

const parseScopeArg = (
  token: string | undefined,
  fallback: McpCommandContext & { chatType: string },
): McpScope | { error: string } => {
  const raw = (token ?? "personal").trim();
  const [kind, idPart] = raw.includes(":") ? raw.split(":", 2) : [raw, ""];
  if (kind !== "personal" && kind !== "group") {
    return { error: "作用域必须是 personal 或 group。" };
  }
  if (idPart) {
    const scopeId = Number(idPart);
    if (!Number.isInteger(scopeId)) {
      return { error: "作用域 ID 无效。" };
    }
    return { scopeId, scopeType: kind };
  }
  if (kind === "personal") {
    return { scopeId: fallback.tgUserId, scopeType: "personal" };
  }
  if (fallback.chatType !== "group" && fallback.chatType !== "supergroup") {
    return { error: "group 作用域只能在群组中使用，或使用 group:<chatId>。" };
  }
  return { scopeId: fallback.chatId, scopeType: "group" };
};

const canManageScope = async (input: {
  actorId: number;
  scopeType: McpScopeType;
  scopeId: number;
  chatId: number;
  chatType: string;
}): Promise<boolean> => {
  const adminChatId = Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID);
  if (Number.isFinite(adminChatId) && adminChatId !== 0 && input.actorId === adminChatId) {
    return true;
  }
  if (input.scopeType === "personal") {
    return input.actorId === input.scopeId;
  }
  if (input.chatType !== "group" && input.chatType !== "supergroup") {
    return false;
  }
  if (input.chatId !== input.scopeId) {
    return false;
  }
  try {
    const member = await api.getChatMember({
      chat_id: input.scopeId,
      user_id: input.actorId,
    });
    return member?.status === "administrator" || member?.status === "creator";
  } catch (error) {
    await notifyError("handlers/message:mcp-admin-check", error);
    return false;
  }
};

export const handleMcpCommand = async (
  message: { text?: string; chat?: { type?: string }; message_thread_id?: number },
  ctx: McpCommandContext,
): Promise<boolean> => {
  const parsed = parseBotCommand(typeof message.text === "string" ? message.text.trim() : "");
  if (!parsed || "ignored" in parsed || parsed.command !== "mcp") {
    return false;
  }
  const chatType = message.chat?.type ?? "";
  const parts = (message.text ?? "")
    .replace(/\/mcp\s*/u, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const sub = (parts[0] ?? "help").toLowerCase();
  const { chatId } = ctx;
  const { tgUserId } = ctx;

  if (sub === "help") {
    await sendText(chatId, MCP_HELP, message.message_thread_id);
    return true;
  }

  const scope = parseScopeArg(parts[1], { chatId, chatType, tgUserId });
  if ("error" in scope) {
    await sendText(chatId, `❌ ${scope.error}`, message.message_thread_id);
    return true;
  }
  if (
    !(await canManageScope({
      actorId: tgUserId,
      chatId,
      chatType,
      scopeId: scope.scopeId,
      scopeType: scope.scopeType,
    }))
  ) {
    await sendText(chatId, "❌ 无权限管理该 MCP 作用域。", message.message_thread_id);
    return true;
  }

  try {
    const handled = await dispatchMcpCommand({
      chatId,
      messageThreadId: message.message_thread_id,
      parts,
      scope,
      sub,
      tgUserId,
    });
    if (handled) {
      return true;
    }
  } catch (error) {
    await notifyError("handlers/message:mcp", error);
    await sendText(chatId, "❌ MCP 命令执行失败。", message.message_thread_id);
    return true;
  }

  await sendText(chatId, MCP_HELP, message.message_thread_id);
  return true;
};

interface DispatchInput {
  sub: string;
  parts: string[];
  scope: McpScope;
  chatId: number;
  tgUserId: number;
  messageThreadId?: number;
}

async function dispatchMcpCommand(input: DispatchInput): Promise<boolean> {
  switch (input.sub) {
    case "list": {
      return await mcpList(input);
    }
    case "add": {
      return await mcpAdd(input);
    }
    case "remove":
    case "enable":
    case "disable": {
      return await mcpToggle(input);
    }
    case "allow": {
      return await mcpAllow(input);
    }
    case "header": {
      return await mcpHeader(input);
    }
    default: {
      return false;
    }
  }
}

async function mcpList(input: DispatchInput): Promise<boolean> {
  const items = await listMcpServers(input.scope);
  if (items.length === 0) {
    await sendText(input.chatId, "（无 MCP 配置）", input.messageThreadId);
    return true;
  }
  await sendText(input.chatId, items.map(redactConfigForDisplay).join("\n"), input.messageThreadId);
  return true;
}

async function mcpAdd(input: DispatchInput): Promise<boolean> {
  const name = normalizeMcpName(input.parts[2]);
  const url = normalizeMcpUrl(input.parts[3]);
  if (!name || !url) {
    await sendText(
      input.chatId,
      "❌ 用法：/mcp add <personal|group> <name> <https-url>",
      input.messageThreadId,
    );
    return true;
  }
  await createMcpServer({ createdBy: input.tgUserId, name, scope: input.scope, url });
  await sendText(
    input.chatId,
    `✅ 已添加 MCP server：${name}（默认禁用，allowlist 为空）`,
    input.messageThreadId,
  );
  return true;
}

async function mcpToggle(input: DispatchInput): Promise<boolean> {
  const { sub } = input;
  const name = normalizeMcpName(input.parts[2]);
  if (!name) {
    await sendText(
      input.chatId,
      `❌ 用法：/mcp ${sub} <personal|group> <name>`,
      input.messageThreadId,
    );
    return true;
  }
  const ok =
    sub === "remove"
      ? await removeMcpServer(input.scope, name)
      : await setMcpServerEnabled(input.scope, name, sub === "enable");
  await sendText(
    input.chatId,
    ok ? `✅ ${sub} ${name}` : "❌ 未找到该 MCP server。",
    input.messageThreadId,
  );
  return true;
}

async function mcpAllow(input: DispatchInput): Promise<boolean> {
  const name = normalizeMcpName(input.parts[2]);
  const raw = input.parts[3];
  if (!name || !raw) {
    await sendText(
      input.chatId,
      "❌ 用法：/mcp allow <personal|group> <name> <tool1,tool2|*|none>",
      input.messageThreadId,
    );
    return true;
  }
  const allow: string[] | "*" =
    raw === "*"
      ? "*"
      : raw.toLowerCase() === "none"
        ? []
        : raw
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean);
  const ok = await setMcpServerAllowTools(input.scope, name, allow);
  await sendText(
    input.chatId,
    ok ? `✅ 已更新 allowlist：${name}` : "❌ 未找到该 MCP server。",
    input.messageThreadId,
  );
  return true;
}

async function mcpHeader(input: DispatchInput): Promise<boolean> {
  const name = normalizeMcpName(input.parts[2]);
  const headerName = input.parts[3]?.trim();
  const valueToken = input.parts.slice(4).join(" ");
  if (!name || !headerName || !valueToken) {
    await sendText(
      input.chatId,
      "❌ 用法：/mcp header <personal|group> <name> <Header-Name> <value|->",
      input.messageThreadId,
    );
    return true;
  }
  const ok = await setMcpServerHeader(
    input.scope,
    name,
    headerName,
    valueToken === "-" ? null : valueToken,
  );
  await sendText(
    input.chatId,
    ok ? `✅ 已更新 header：${headerName}` : "❌ 未找到该 MCP server。",
    input.messageThreadId,
  );
  return true;
}

interface ToolsCommandContext {
  chatId: number;
  chatType: string;
  tgUserId: number;
}

export const handleToolsCommand = async (
  message: { text?: string; chat?: { type?: string }; message_thread_id?: number },
  ctx: ToolsCommandContext,
): Promise<boolean> => {
  const parsed = parseBotCommand(typeof message.text === "string" ? message.text.trim() : "");
  if (!parsed || "ignored" in parsed || parsed.command !== "tool") {
    return false;
  }
  const parts = parsed.args.split(/\s+/).filter(Boolean);
  const chatType = message.chat?.type ?? ctx.chatType;
  const isPrivate = chatType === "private";
  const isGroup = chatType === "group" || chatType === "supergroup";

  if (parts.length === 0) {
    // List tools for current context scope
    const servers: McpServerConfig[] = [];
    if (isPrivate) {
      servers.push(
        ...(await listEnabledMcpServers({ scopeId: ctx.tgUserId, scopeType: "personal" })),
      );
    } else if (isGroup) {
      const groupServers = await listEnabledMcpServers({ scopeId: ctx.chatId, scopeType: "group" });
      const personalServers = await listEnabledMcpServers({
        scopeId: ctx.tgUserId,
        scopeType: "personal",
      });
      const byId = new Map<number, McpServerConfig>();
      for (const s of [...groupServers, ...personalServers]) {
        byId.set(s.id, s);
      }
      servers.push(...byId.values());
    } else {
      await sendText(ctx.chatId, "❌ /tools 仅支持私聊或群组。", message.message_thread_id);
      return true;
    }
    if (servers.length === 0) {
      await sendText(ctx.chatId, "（无已启用的 MCP server）", message.message_thread_id);
      return true;
    }
    const lines: string[] = [];
    for (const server of servers) {
      lines.push(server.name, "----");
      const enabled: string[] = [];
      const disabled: string[] = [];
      try {
        const listed = await listMcpTools(server);
        for (const t of listed.tools) {
          if (isToolAllowed(server, t.name)) {
            enabled.push(t.name);
          } else {
            disabled.push(t.name);
          }
        }
      } catch (error) {
        await notifyError("handlers/message:tools-list", error);
        lines.push("（远程工具列表获取失败）");
        continue;
      }
      lines.push(
        "已启用工具",
        enabled.length > 0 ? enabled.join(", ") : "(无)",
        "----",
        "未启用工具",
        disabled.length > 0 ? disabled.join(", ") : "(无)",
        "----",
      );
    }
    await sendText(ctx.chatId, lines.join("\n").trim(), message.message_thread_id);
    return true;
  }

  // Call tool: /tools <serverName> <toolName> [jsonArgs]
  const serverName = parts[0];
  const toolName = parts[1];
  const argsRaw = parts.slice(2).join(" ");
  if (!serverName || !toolName) {
    await sendText(
      ctx.chatId,
      "❌ 用法：/tools <server> <tool> [jsonArgs]",
      message.message_thread_id,
    );
    return true;
  }
  const allServers: McpServerConfig[] = [];
  if (isPrivate) {
    allServers.push(...(await listMcpServers({ scopeId: ctx.tgUserId, scopeType: "personal" })));
  } else if (isGroup) {
    const groupServers = await listMcpServers({ scopeId: ctx.chatId, scopeType: "group" });
    const personalServers = await listMcpServers({ scopeId: ctx.tgUserId, scopeType: "personal" });
    const byId = new Map<number, McpServerConfig>();
    for (const s of [...groupServers, ...personalServers]) {
      byId.set(s.id, s);
    }
    allServers.push(...byId.values());
  }
  const server = allServers.find((s) => s.name === serverName);
  if (!server) {
    await sendText(ctx.chatId, `❌ 未找到 MCP server：${serverName}`, message.message_thread_id);
    return true;
  }
  if (!server.enabled) {
    await sendText(ctx.chatId, `❌ MCP server 已禁用：${serverName}`, message.message_thread_id);
    return true;
  }
  if (!isToolAllowed(server, toolName)) {
    await sendText(ctx.chatId, `❌ 工具未启用：${toolName}`, message.message_thread_id);
    return true;
  }
  let args: unknown = {};
  if (argsRaw) {
    try {
      args = JSON.parse(argsRaw);
    } catch {
      await sendText(ctx.chatId, "❌ 参数必须是合法 JSON。", message.message_thread_id);
      return true;
    }
  }
  try {
    const result = await callMcpTool(server, toolName, args);
    await sendText(
      ctx.chatId,
      result.isError ? `❌ ${result.text}` : result.text,
      message.message_thread_id,
    );
  } catch (error) {
    await notifyError("handlers/message:tools-call", error);
    await sendText(
      ctx.chatId,
      `❌ 工具调用失败：${safeMcpError(error, server)}`,
      message.message_thread_id,
    );
  }
  return true;
};
