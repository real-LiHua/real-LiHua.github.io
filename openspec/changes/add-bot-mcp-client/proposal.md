# Proposal

## Why

The bot's AI conversation (`src/bot/handlers/message.ts`, `src/bot/lib/ai.ts`) can only generate plain text replies. There is no way to give it external tools, so it cannot query or act through user-selected services. Adding an MCP client lets configured MCP servers expose tools to the existing AI conversation without hard-coding each integration.

## What Changes

- Add MCP client support for the bot's existing Telegram AI conversation (private chat, group, supergroup). The bot acts as an MCP **client** only; it does not expose an MCP server.
- Support remote MCP servers over **Streamable HTTP** only. `tools/list` and `tools/call` are in scope; resources, prompts, and SSE/subscription flows are out of scope.
- Store MCP server configuration in the bot database (DB table) and manage it through bot commands.
- Apply scope rules:
  - Private chat: use the user's personal MCP configuration.
  - Group/supergroup: use the group's MCP configuration merged with the speaking user's personal MCP configuration, deduped.
  - Configuration permission: a user may manage their own personal scope; a group chat may be managed only by that group's administrators; bot global admin (`TSDOWN_ADMIN_CHAT_ID`) may manage any scope.
- When MCP tools are available for the effective scope, AI replies may invoke them through the existing model/tool-calling path. All users in that scope may trigger MCP tools during AI conversation; tool exposure is limited by configured server/tool allowlists.
- Add safety limits: server/tool allowlist, per-call timeout, bounded tool result size, bounded tool-call steps, and redacted error/log handling (no secrets).

## Capabilities

### New Capabilities

- `bot-mcp-client`: MCP client configuration, scope resolution, and tool use inside the bot AI conversation.

### Modified Capabilities

None.

## Impact

- Bot code: `src/bot/handlers/message.ts` (command dispatch / AI flow), `src/bot/lib/ai.ts` (tool-capable model call), new MCP client/config modules under `src/bot/lib/`, command handling for MCP management.
- Data: new tgcloud DB table(s) in `src/bot/schema.ts` for MCP server config (and any minimal supporting state); requires migration/deploy.
- SDK/runtime: uses `sdk.fetch` / `sdk.db` / `sdk.cache` in the tgcloud V8 isolate. No stdio MCP transport. `@xsai/text` already supports tools; the implementation must fit the packaged `vp pack` bundle (`vite.config.ts`) and tgcloud module limits.
- Tests: unit tests for config/scope resolution, MCP JSON-RPC client behavior, tool mapping/limits, and AI/tool-call flow; runtime smoke via `tgcloud run`/test bot.
- No website/ Astro UI changes. No existing OpenSpec spec requirements change.
