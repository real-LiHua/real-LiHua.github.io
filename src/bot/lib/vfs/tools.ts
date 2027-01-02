import { tool } from "@xsai/text";

import { notifyError } from "../notify-error.js";
import { normalizePath } from "../fs-path.js";
import { writeFile } from "../fs.js";
import { executeVfsBash, formatVfsBashResult } from "../vfs-bash.js";

const MAX_TOOL_RESULT_CHARS = 8000;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const asString = (value: unknown): string | null => (typeof value === "string" ? value : null);

const truncate = (value: string): string => {
  if (value.length <= MAX_TOOL_RESULT_CHARS) {
    return value;
  }
  return `${value.slice(0, MAX_TOOL_RESULT_CHARS)}\n[truncated]`;
};

const formatToolError = async (error: unknown): Promise<string> => {
  await notifyError("lib/vfs-tools", error);
  if (error instanceof Error) {
    return truncate(`VFS tool error: ${error.message}`);
  }
  return "VFS tool unavailable";
};

/**
 * Build VFS tools pinned to the current Telegram user.
 * @param context - Trusted turn context; `ownerId` is never supplied by the model.
 * @returns xsAI tool definitions for the AI conversation.
 */
export const resolveVfsTools = (context: { tgUserId: number }) => {
  const ownerId = context.tgUserId;
  return [
    tool({
      description:
        "Run a command in a virtual shell over the current user's VFS only. No real system commands, no processes, no network. Supported: pwd, ls, cat, mkdir, rmdir, rm, cp, mv, touch, stat, ln -s, readlink, echo, help. No pipes/redirects/&&/||/;/globs/variables. Use cwd to set working directory (default /).",
      execute: async (input: unknown) => {
        const record = asRecord(input);
        const command = asString(record?.command);
        if (command === null || command.trim() === "") {
          return "Invalid command: expected a non-empty string";
        }
        const cwdValue = record?.cwd;
        const cwd = cwdValue === undefined ? "/" : asString(cwdValue);
        if (cwd === null) {
          return "Invalid cwd: expected a string";
        }
        try {
          const result = await executeVfsBash({ command, cwd, ownerId });
          return formatVfsBashResult(result);
        } catch (error) {
          return formatToolError(error);
        }
      },
      inputSchema: {
        properties: {
          command: { description: "Single shell-like command to run", type: "string" },
          cwd: {
            description: "Working directory (absolute or relative to /). Default: /",
            type: "string",
          },
        },
        required: ["command"],
        type: "object",
      } as any,
      name: "vfs_bash",
    }),
    tool({
      description:
        "Write UTF-8 text content to a file in the current user's VFS. Creates parent path? No - parent must exist; use vfs_bash mkdir -p first. Overwrites existing regular files.",
      execute: async (input: unknown) => {
        const record = asRecord(input);
        const path = asString(record?.path);
        const content = asString(record?.content);
        if (path === null || path.trim() === "") {
          return "Invalid path: expected a non-empty string";
        }
        if (content === null) {
          return "Invalid content: expected a string";
        }
        try {
          const normalized = normalizePath(path);
          const statResult = await writeFile(normalized, ownerId, content);
          return truncate(
            JSON.stringify({ ok: true, path: statResult.path, size: statResult.size }),
          );
        } catch (error) {
          if (error instanceof Error && "code" in error) {
            const code = (error as { code?: unknown }).code;
            const message = error.message;
            const p = (error as { path?: unknown }).path;
            return truncate(
              JSON.stringify({
                code: typeof code === "string" ? code : "ERROR",
                message,
                ok: false,
                path: typeof p === "string" ? p : path,
              }),
            );
          }
          return formatToolError(error);
        }
      },
      inputSchema: {
        properties: {
          content: { description: "UTF-8 text content to write", type: "string" },
          path: { description: "Absolute or relative VFS path", type: "string" },
        },
        required: ["path", "content"],
        type: "object",
      } as any,
      name: "vfs_write_file",
    }),
  ];
};
