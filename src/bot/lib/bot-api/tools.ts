import { api } from "sdk";
import { tool } from "@xsai/text";

import { truncateToolResult } from "../mcp/client.js";
import { notifyError } from "../notify-error.js";

const MAX_ADMINISTRATORS = 20;
const MAX_TOOL_RESULT_CHARS = 8000;

const EMPTY_OBJECT_SCHEMA = { properties: {}, type: "object" } as const;
const USER_ID_SCHEMA = {
  properties: { user_id: { type: "integer" } },
  required: ["user_id"],
  type: "object",
} as const;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const parseUserId = (input: unknown): number | null => {
  const value = asRecord(input)?.user_id;
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
};

const serializeResult = (value: unknown): string =>
  truncateToolResult(JSON.stringify(value) ?? "", MAX_TOOL_RESULT_CHARS);

interface BotApiErrorDetails {
  code?: unknown;
  description?: unknown;
}

const errorDetails = (error: unknown): BotApiErrorDetails | null =>
  error instanceof Error ? (error as Error & BotApiErrorDetails) : null;

const botApiErrorCode = (error: unknown): number | null => {
  const code = errorDetails(error)?.code;
  return typeof code === "number" ? code : null;
};

const formatToolError = async (error: unknown): Promise<string> => {
  const code = botApiErrorCode(error);
  if (code !== null) {
    let message = error instanceof Error ? error.message : String(error);
    const description = errorDetails(error)?.description;
    if (typeof description === "string") {
      message = description;
    }
    return truncateToolResult(`Bot API ${code}: ${message}`, MAX_TOOL_RESULT_CHARS);
  }
  await notifyError("lib/bot-api-tools", error);
  return "Bot API tool unavailable";
};

/**
 * Build the fixed read-only Bot API toolset pinned to the current chat.
 * @param context - Trusted turn context; `chatId` is never supplied by the model.
 * @returns xsAI tool definitions for the AI conversation.
 */
export const resolveBotApiTools = (context: { chatId: number }) => {
  const chatId = context.chatId;
  return [
    tool({
      description: "Get basic metadata of the current chat: id, type, optional title and username.",
      execute: async () => {
        try {
          const chat = asRecord(await api.getChat({ chat_id: chatId }));
          return serializeResult({
            id: typeof chat?.id === "number" ? chat.id : chatId,
            type: typeof chat?.type === "string" ? chat.type : "unknown",
            ...(typeof chat?.title === "string" ? { title: chat.title } : {}),
            ...(typeof chat?.username === "string" ? { username: chat.username } : {}),
          });
        } catch (error) {
          return formatToolError(error);
        }
      },
      inputSchema: EMPTY_OBJECT_SCHEMA as any,
      name: "bot_api__get_chat",
    }),
    tool({
      description: "Get the member count of the current chat.",
      execute: async () => {
        try {
          const count = await api.getChatMemberCount({ chat_id: chatId });
          return serializeResult({ count: typeof count === "number" ? count : null });
        } catch (error) {
          return formatToolError(error);
        }
      },
      inputSchema: EMPTY_OBJECT_SCHEMA as any,
      name: "bot_api__get_chat_member_count",
    }),
    tool({
      description: "Get the membership status of a user in the current chat.",
      execute: async (input: unknown) => {
        const userId = parseUserId(input);
        if (userId === null) {
          return "Invalid user_id: expected a positive integer";
        }
        try {
          const member = await api.getChatMember({ chat_id: chatId, user_id: userId });
          return serializeResult({
            status: typeof member?.status === "string" ? member.status : "unknown",
          });
        } catch (error) {
          return formatToolError(error);
        }
      },
      inputSchema: USER_ID_SCHEMA as any,
      name: "bot_api__get_chat_member",
    }),
    tool({
      description: "List up to 20 administrators of the current chat.",
      execute: async () => {
        try {
          const admins = await api.getChatAdministrators({ chat_id: chatId });
          const list = Array.isArray(admins) ? admins : [];
          return serializeResult({
            administrators: list.slice(0, MAX_ADMINISTRATORS).map((entry) => {
              const record = asRecord(entry);
              const user = asRecord(record?.user);
              return {
                ...(typeof user?.id === "number" ? { user_id: user.id } : {}),
                status: typeof record?.status === "string" ? record.status : "unknown",
              };
            }),
          });
        } catch (error) {
          return formatToolError(error);
        }
      },
      inputSchema: EMPTY_OBJECT_SCHEMA as any,
      name: "bot_api__get_chat_administrators",
    }),
  ];
};
