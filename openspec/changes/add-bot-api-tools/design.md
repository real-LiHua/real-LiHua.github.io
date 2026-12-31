# Design

## Context

`handleAIConversation` (`src/bot/handlers/message.ts:220`) allows any user in a private, group, or supergroup chat to trigger an AI turn. `handleAiTurn` (`src/bot/lib/ai.ts:116`) resolves MCP tools via `resolveEffectiveMcpTools` and passes them to `chatCompletion` with `maxSteps: 4`. `sdk.api` is a Proxy over the Telegram Bot API (`src/bot/docs/tgcloud-sdk.md:361-389`): method params use snake_case, successful calls return the unwrapped `result`, and failures throw `BotApiError` with `.code`/`.description`/`.parameters`. Bot code runs in a tgcloud V8 isolate with no timers.

See proposal.md for motivation and `specs/bot-api-tools/spec.md` for requirements.

## Goals / Non-Goals

**Goals:**

- Give the AI conversation safe read-only awareness of the chat it is in.
- Make cross-chat targeting and write operations structurally impossible from model arguments.
- Reuse the existing `@xsai/text` `tool()` integration and bounded result/step model.

**Non-Goals:**

- Write/admin Bot API tools (`sendMessage`, `deleteMessage`, `banChatMember`, `pinChatMessage`, `editMessageText`, media uploads). The AI already replies to the current chat through `replyAi`.
- `getUpdates`, `setWebhook`, or any method that conflicts with platform-managed webhook delivery.
- Generic `api.<method>(params)` dispatch from model output, MCP server exposure, Mini App changes.

## Decisions

### 1. Fixed whitelist, never dynamic dispatch

Implement `resolveBotApiTools(input: AiTurnInput)` in `src/bot/lib/bot-api/tools.ts` returning exactly four `@xsai/text` tools with static JSON schemas:

| Model-visible name                 | Model arguments     | `api` call                            | Projected result                  |
| ---------------------------------- | ------------------- | ------------------------------------- | --------------------------------- |
| `bot_api__get_chat`                | none                | `getChat({ chat_id })`                | `{ id, type, title?, username? }` |
| `bot_api__get_chat_member_count`   | none                | `getChatMemberCount({ chat_id })`     | `{ count }`                       |
| `bot_api__get_chat_member`         | `user_id` (integer) | `getChatMember({ chat_id, user_id })` | `{ status }`                      |
| `bot_api__get_chat_administrators` | none                | `getChatAdministrators({ chat_id })`  | first 20 `{ status, user_id }`    |

Rationale: `sdk.api` is an unrestricted Proxy, and AI turns have no authorization check. A static allowlist keeps the attack surface auditable and avoids prompt-injection-driven API calls. Alternative considered: expose a generic `bot_api_call` tool with a method allowlist — rejected because method names and parameter shapes would still be model-controlled.

### 2. Trusted context pinning

No tool schema declares `chat_id`, `message_thread_id`, or arbitrary Bot API params. Each tool's `execute` closure reads `input.chatId` from the server-side `AiTurnInput`; unknown keys in model arguments are ignored by the narrow projection/parameter construction (only `user_id` is read for `get_chat_member`, validated as an integer).

Rationale: pinning happens in code, not in the system prompt, so prompt injection cannot redirect a tool to another chat. Group members may query their own group's metadata without being group administrators, matching the existing MCP tool availability rule (`openspec/changes/add-bot-mcp-client/specs/bot-mcp-client/spec.md:66`).

### 3. Result projection and error containment

Each `execute` catches errors and returns bounded text rather than throwing:

- `BotApiError`: return `Bot API <code>: <description>` (429 does not retry; no timers exist in the isolate to wait for `retry_after`).
- Any other error: call `notifyError("lib/bot-api-tools", error)` and return a generic `Bot API tool unavailable` string.
- Projected results are JSON-stringified and run through the existing `truncateToolResult(..., 8000)` guard (`src/bot/lib/mcp/tools.ts:15`). Projections exclude `phone_number`, `file_id`, `custom_title`, and full `user` objects.

Rationale: raw Telegram objects are verbose and can contain personal data; an uncaught tool error would abort the whole `generateText` turn.

### 4. Composition with MCP tools

`handleAiTurn` concatenates `resolveBotApiTools(input)` before `resolveEffectiveMcpTools(...)` and enforces `MAX_TOOLS_PER_TURN` (32) across the combined list. Built-in tools are added first so a fully configured MCP environment cannot crowd them out; MCP tools fill the remaining slots and are deduped by name. `maxSteps` stays 4. When no MCP tools resolve, the four built-ins are still passed to `chatCompletion`.

Rationale: preserves existing MCP behavior and budgets while guaranteeing the built-in tools exist. Alternative: append built-ins after MCP tools — rejected because 32 MCP tools would silently disable them.

### 5. Local SDK types

`src/bot/sdk.d.ts:160` currently declares only `getChatMember` and `sendMessage`. Add local declarations for `getChat`, `getChatMemberCount`, and `getChatAdministrators` plus narrow return shapes; the runtime Proxy supports them without SDK changes.

## Risks / Trade-offs

- **Zero-config cost increase**: built-in tools are now always present, so `chatCompletion` always takes the `tools` branch (`maxSteps: 4` ceiling). Actual extra latency only occurs when the model chooses a tool; keep descriptions short.
- **Prompt injection through chat metadata**: chat titles are untrusted user content. Project to a few fields, cap result length, and never treat tool output as instructions.
- **Bot permissions**: `getChatAdministrators` or `getChat` can fail with 400/403 in chats where the bot has limited privileges; returning a compact error string keeps the reply usable.
- **Future write tools**: adding `sendMessage` later needs its own authorization decision (global admin check via `TSDOWN_ADMIN_CHAT_ID`) and a per-turn call cap; deliberately deferred.

## Migration Plan

None. No DB schema or command changes; deploy bot code only. Rollback: revert the `handleAiTurn` composition and remove `src/bot/lib/bot-api/tools.ts`.

## Open Questions

None. Write-capable Bot API tools are explicitly deferred to a separate change.
