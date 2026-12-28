# Spec Delta

## Purpose

Defines the observable behavior of the Telegram bot's private-chat AI conversation, including dispatch order, user filtering, commands, context and history, model invocation, and error handling as implemented today.

## ADDED Requirements

### Requirement: Message eligibility and user filtering

The bot MUST ignore messages without numeric chat and sender identifiers and MUST ignore all messages from users on the configured ignored-user list before any comment-reply or AI handling. Only private chat text messages are eligible for AI conversation; group chats and non-text messages MUST be ignored.

#### Scenario: Ignored user sends a message

- **WHEN** a private message arrives from a Telegram user ID on the ignored-user list (currently `107_550_100`)
- **THEN** the bot sends no reply, performs no database or model call, and does not process a notification reply

#### Scenario: Ineligible message arrives

- **WHEN** a message lacks a numeric chat or sender ID, is sent to a group chat, or contains no non-empty text after trimming
- **THEN** the bot ignores the message without calling the model or changing conversation history

### Requirement: Notification-reply handling takes precedence

The bot MUST check for a reply to a stored bot notification message before entering the AI path. A notification reply is accepted only from the notification's recipient for type `comment_reply` with a valid body (trimmed, non-empty, at most 1000 characters); when a notification message matches, the bot MUST NOT enter the AI path even if validation fails.

#### Scenario: Valid comment reply

- **WHEN** the notification recipient replies to a `comment_reply` notification with valid text
- **THEN** the bot inserts a child comment for that notification's slug and parent comment, then replies `✅ 已发布你的回复。`

#### Scenario: Unauthorized or invalid notification reply

- **WHEN** a message replies to a stored notification but the sender is not the recipient, the type is not `comment_reply`, or the body is invalid
- **THEN** the bot inserts no comment, sends no AI reply, and does not call the model

### Requirement: Command syntax and built-in commands

In private chat, a command MUST match `/COMMAND` or `/COMMAND@Li_Hua_bot` (case-insensitive command and bot username) with optional whitespace-separated arguments; a command addressed to any other `@username` MUST be ignored without calling the model. Commands MUST be handled without invoking the model and MUST remain available when AI conversation is disabled.

#### Scenario: Command addressed to this bot or without a username

- **WHEN** a private message contains `/ai on`, `/ai off`, `/ai clear`, `/ai help`, bare `/ai`, or `/help` with no arguments, optionally suffixed with `@Li_Hua_bot`
- **THEN** the bot executes that command directly and sends the corresponding Chinese confirmation or help text without calling the model

#### Scenario: Command addressed to another bot or unknown subcommand

- **WHEN** a private message contains `/ai help@OtherBot` or `/ai <unknown>`
- **THEN** a command for another bot is ignored entirely, while an unknown `/ai` subcommand replies with `未知命令：/ai <args>` followed by the help text without calling the model

### Requirement: AI enablement state

AI conversation MUST be enabled by default for each Telegram user. `/ai off` MUST disable it and `/ai on` MUST re-enable it; while disabled, non-command private text messages MUST be silently ignored without model calls or history changes.

#### Scenario: AI disabled then messaged

- **WHEN** a user has run `/ai off` and then sends ordinary private text
- **THEN** the bot sends no reply and does not call the model or modify history

#### Scenario: AI re-enabled

- **WHEN** a disabled user runs `/ai on` and then sends ordinary private text
- **THEN** the bot confirms `✅ 已开启 AI 对话。` and then processes the text through the AI conversation

### Requirement: Context assembly and conversation history

The bot MUST prepend the site-assistant system prompt to persisted history and the current user message, cap the context sent to the model at 4096 estimated tokens (`ceil(characters / 4)`) while keeping the system prompt and the most recent fitting messages in chronological order, and persist only the last 20 messages of successful exchanges per `(chat_id, tg_user_id)`.

#### Scenario: Long conversation exceeds the context budget

- **WHEN** the assembled messages exceed 4096 estimated tokens
- **THEN** the bot keeps the system prompt and drops older non-system messages until the remaining messages fit, preserving order

#### Scenario: Successful exchange updates history

- **WHEN** the model returns a non-empty answer
- **THEN** the bot stores the user message and assistant reply in that pair's conversation history, retaining at most the 20 most recent messages, and sends the answer

#### Scenario: Clear or corrupt history

- **WHEN** a user runs `/ai clear` or stored history is not valid JSON
- **THEN** the bot replies `✅ 已清空对话历史。` after clearing, or treats corrupt history as empty on the next exchange

### Requirement: Model invocation and failure handling

The bot MUST call an external OpenAI-compatible chat endpoint configured by `TSDOWN_OPENAI_BASE_URL`, `TSDOWN_OPENAI_API_KEY`, and `TSDOWN_OPENAI_MODEL`, using a system prompt that constrains replies to concise Chinese (at most two paragraphs), forbids fabricated site features, and admits uncertainty. When the key is missing, the model returns empty text, or the call fails, the bot MUST reply `❌ 暂时不可用，稍后再试。` without exposing error details and MUST NOT save the failed turn.

#### Scenario: Missing API key or empty model reply

- **WHEN** `TSDOWN_OPENAI_API_KEY` is not configured or the model returns empty content
- **THEN** the call fails and the user receives only the generic unavailable message

#### Scenario: Model call fails

- **WHEN** the external chat endpoint errors or times out
- **THEN** the bot replies `❌ 暂时不可用，稍后再试。`, does not append the turn to history, and does not retry automatically

### Requirement: Outbound replies, error reporting, and quota boundaries

Outbound replies MUST be truncated to 4096 characters. Uncaught handler errors MUST be reported to the administrator chat configured by `TSDOWN_ADMIN_CHAT_ID`. The bot MUST NOT enforce a per-user daily quota and MUST NOT automatically retry failed model calls; the daily usage table is reserved for future quota logic.

#### Scenario: Long assistant answer

- **WHEN** the model returns more than 4096 characters
- **THEN** the bot sends only the first 4096 characters to the user

#### Scenario: Uncaught handler exception

- **WHEN** an unexpected exception reaches the message handler's top level
- **THEN** an error notification is sent to `TSDOWN_ADMIN_CHAT_ID` without altering the user-facing generic failure behavior
