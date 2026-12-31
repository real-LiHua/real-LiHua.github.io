# Proposal

## Why

The bot's AI conversation (`src/bot/lib/ai.ts`, `src/bot/handlers/message.ts`) can discover and call MCP tools, but has no built-in way to answer questions about the Telegram chat it is running in (chat title/type, member count, member status, administrators). `sdk.api` is a Proxy that dispatches any Bot API method, and AI conversations are open to every user in private and group chats, so exposing it directly would let prompt injection send messages to other chats, delete messages, ban members, or call `getUpdates` against the platform-managed webhook.

## What Changes

- Add a fixed, read-only allowlist of Bot API tools to the existing AI conversation, scoped to the current chat only: `bot_api__get_chat`, `bot_api__get_chat_member_count`, `bot_api__get_chat_member`, and `bot_api__get_chat_administrators`.
- Pin `chat_id` (and any thread context) from trusted `AiTurnInput` in code; tool input schemas MUST NOT accept a target chat.
- Project Bot API results to narrow, non-sensitive fields and cap result size; convert `BotApiError` and unexpected failures into bounded tool results without breaking the AI turn.
- Merge the built-in tools with MCP tools under the existing per-turn tool and step budgets.

## Capabilities

### New Capabilities

- `bot-api-tools`: Fixed allowlist of current-chat-scoped Bot API tools for AI turns, with trusted chat pinning, result projection, and error containment.

### Modified Capabilities

None.

## Impact

Code: new `src/bot/lib/bot-api/tools.ts`, `src/bot/lib/ai.ts` (tool composition), `src/bot/sdk.d.ts` (local type declarations for the added `api` methods), and `src/bot/lib/mcp/tools.ts` (shared tool budget constant, if needed). Tests: `tests/unit/bot-api-tools.test.ts`. No DB schema, command, endpoint, or user-facing reply contract changes. Write-capable Bot API tools (e.g. `sendMessage`) are out of scope for this change.
