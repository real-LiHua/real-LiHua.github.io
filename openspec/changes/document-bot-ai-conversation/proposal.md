# Proposal

## Why

The bot's AI conversation behavior is currently described only by an informal implementation note (`src/bot/docs/ai-conversation.md`), which has drifted from the code (for example, quota logic was removed while `ai_usage` remains) and does not cover the ignored-user short-circuit added in `src/bot/handlers/message.ts`. A verifiable requirement baseline grounded in the current implementation is needed before further bot AI work.

## What Changes

- Define a `bot-ai-conversation` capability for the bot's private-chat AI conversation, command handling, user filtering, context/history management, and model invocation boundaries.
- Record the current behavior as MUST requirements with testable scenarios, including the ignored Telegram user ID list, command syntax, cache-based enablement, truncation limits, and generic error replies.
- Document the module mapping, configuration, database tables, and known limits (no quota enforcement, no model switching, no tool calling, no retries).
- No runtime behavior changes; planning artifacts only.

## Capabilities

### New Capabilities

- `bot-ai-conversation`: Private-chat AI conversation requirements derived from the current bot implementation, including dispatch order, commands, enablement, context/history, model calls, and error handling.

### Modified Capabilities

None.

## Impact

Planning artifacts only in `openspec/changes/document-bot-ai-conversation/`. The documented behavior concerns `src/bot/handlers/message.ts`, `src/bot/lib/ai.ts`, `src/bot/lib/notify-error.ts`, `src/bot/schema.ts`, and `src/bot/docs/ai-conversation.md`. No application code, Bot API contract, or dependency changes.
