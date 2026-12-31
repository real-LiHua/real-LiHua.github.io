import { handleReplCommand } from "./repl.js";
import { handleAiCommand, handleClearCommand, handleHelpCommand } from "./ai.js";
import { handleMcpCommand, handleToolsCommand } from "../mcp/commands.js";

export interface CommandContext {
  chatId: number;
  chatType: string;
  message: { text?: string; chat?: { type?: string }; message_thread_id?: number };
  tgUserId: number;
}

export type CommandHandler = (ctx: CommandContext) => Promise<boolean>;

export interface CommandDef {
  adminOnly?: boolean;
  handler: CommandHandler;
  name: string;
  scope: "auto" | "group" | "personal";
}

const registry = new Map<string, CommandDef>();

export const registerCommand = (def: CommandDef): void => {
  registry.set(def.name, def);
};

export const getCommand = (name: string): CommandDef | undefined => registry.get(name);

export const allCommands = (): CommandDef[] => [...registry.values()];

registerCommand({
  handler: async (ctx) =>
    handleMcpCommand(ctx.message, { chatId: ctx.chatId, tgUserId: ctx.tgUserId }),
  name: "mcp",
  scope: "auto",
});

registerCommand({
  handler: async (ctx) =>
    handleToolsCommand(ctx.message, {
      chatId: ctx.chatId,
      chatType: ctx.chatType,
      tgUserId: ctx.tgUserId,
    }),
  name: "tool",
  scope: "auto",
});

registerCommand({
  handler: async (ctx) => {
    const { defaultParser } = await import("./parser.js");
    const parsed = defaultParser.parse(
      typeof ctx.message.text === "string" ? ctx.message.text.trim() : "",
    );
    return handleAiCommand({
      args: parsed?.args ?? "",
      chatId: ctx.chatId,
      messageThreadId: ctx.message.message_thread_id,
      tgUserId: ctx.tgUserId,
    });
  },
  name: "ai",
  scope: "auto",
});

registerCommand({
  handler: async (ctx) =>
    handleHelpCommand({ chatId: ctx.chatId, messageThreadId: ctx.message.message_thread_id }),
  name: "help",
  scope: "auto",
});

registerCommand({
  handler: async (ctx) =>
    handleClearCommand({
      chatId: ctx.chatId,
      messageThreadId: ctx.message.message_thread_id,
      tgUserId: ctx.tgUserId,
    }),
  name: "clear",
  scope: "auto",
});

registerCommand({
  handler: async (ctx) => {
    const { defaultParser } = await import("./parser.js");
    const parsed = defaultParser.parse(
      typeof ctx.message.text === "string" ? ctx.message.text.trim() : "",
    );
    return handleReplCommand({
      args: parsed?.args ?? "",
      chatId: ctx.chatId,
      message: ctx.message,
      tgUserId: ctx.tgUserId,
    });
  },
  name: "repl",
  scope: "auto",
});
