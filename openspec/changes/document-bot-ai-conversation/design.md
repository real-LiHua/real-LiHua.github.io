# Design

## Context

The bot runs as TypeScript modules under `src/bot/` bundled for the Telegram serverless runtime (`sdk` imports, no local server or npm packages at runtime; see `src/bot/AGENTS.md` and root `AGENTS.md` GEN-1). Its AI behavior is currently described by an informal Chinese note at `src/bot/docs/ai-conversation.md`, which omits the ignored-user short-circuit added in the working tree's `src/bot/handlers/message.ts`. See `proposal.md` for motivation and `specs/bot-ai-conversation/spec.md` for the requirement contract.

## Goals / Non-Goals

**Goals:**

- Provide an evidence-based requirement baseline for the bot's private-chat AI conversation that matches the current code.
- Record the module, configuration, and schema mapping behind each observable behavior so future changes can detect drift.
- Make current boundaries (no quota, no model switching, no tool calling, no retries) explicit.

**Non-Goals:**

- Changing any runtime behavior or deploying bot code.
- Designing new capabilities such as quotas, per-user model selection, tool calling, or group-chat AI.
- Replacing `src/bot/docs/ai-conversation.md` in this change (documentation alignment is a follow-up).

## Decisions

- **Capability boundary: `bot-ai-conversation`.** Notification-reply comment publishing is a distinct behavior used only to establish dispatch precedence in the spec, not folded into this capability. Alternative: one broad `bot` capability; rejected because it would mix unrelated comment and AI requirements.
- **Spec describes observable behavior; design holds implementation details.** Module paths, environment variable wiring, library choices, and constants stay here so the spec remains a behavior contract.
- **Dispatch order in `src/bot/handlers/message.ts`:** numeric `chat.id` and `from.id` guard → `IGNORED_TG_USER_IDS` (currently `{107_550_100}`) short-circuit → `handleCommentReply` → private-chat AI path → top-level `notifyError("handlers/message", err)`. Alternative: filtering inside the AI path; rejected because the ignored-user list must also block notification replies.
- **Command and enablement state:** `BOT_COMMAND_RE` accepts `/cmd` or `/cmd@li_hua_bot` case-insensitively; other `@username` suffixes return `ignored`. `/ai on|off` writes `ai:disabled:<tgUserId>` into `cache` with a 30-day TTL (`86_400 * 30` seconds); default is enabled because a cache miss is not `true`. Alternative: persistent DB flag; rejected because the toggle is non-critical and `cache` avoids a schema change.
- **Context and history in `src/bot/lib/ai.ts`:** `truncateMessages` keeps all system messages and walks non-system messages newest-first, stopping at the first message that would exceed `AI_MAX_CONTEXT_TOKENS = 4096`; `estimateTokens` is `Math.ceil(length / 4)`. `saveConversation` stores a JSON array of at most `AI_MAX_HISTORY = 20` messages per `(chatId, tgUserId)`; `getConversation` treats invalid JSON as empty. Alternative: exact tokenizer or unlimited history; rejected due to runtime dependency and context cost constraints.
- **Model invocation and errors:** `chat()` from `@xsai/text-chat` with `generateText` from `@xsai/text`, `temperature = 0.7`, `systemPrompt()` defining a concise Chinese site assistant; `AIError` for `MISSING_KEY` and `EMPTY_REPLY`. Handler catches model errors, reports their details via `notifyError`, and sends `❌ 暂时不可用，稍后再试。` without saving the turn; `reply()` slices to 4096 characters. Full error detail reporting to `TSDOWN_ADMIN_CHAT_ID` is specified by the `expose-bot-error-details-to-admin` change; notification failures are swallowed.

## Risks / Trade-offs

- **Cache volatility →** `cache` may drop `ai:disabled:<tgUserId>`, reverting a disabled user to enabled before the 30-day TTL; accepted because `cache.delete` is unavailable in local SDK types and AI enablement is best-effort.
- **Hardcoded ignored-user set →** requires a code change and deploy to update; acceptable for the current small list, revisit if the list grows.
- **Rough token estimate →** `ceil(chars / 4)` can over- or under-count for non-ASCII text; kept for simplicity with a 4096-token cap.
- **Unenforced quota →** `ai_usage` (`idx_ai_usage_user_date`) exists in `src/bot/schema.ts` but no code reads or writes it, so model spend is unbounded; intentional current state, not a spec requirement.
- **No retries or fallback model →** transient upstream failures surface as a generic message; avoids duplicate calls and hidden cost.
- **Env-fixed model →** `TSDOWN_OPENAI_MODEL` is read at module load; no `/ai model` command.

## Migration Plan

None: this change adds planning artifacts only and does not touch the database or deployed modules. A follow-up change should align `src/bot/docs/ai-conversation.md` (and include the ignored-user rule) if the Chinese implementation note is kept.
