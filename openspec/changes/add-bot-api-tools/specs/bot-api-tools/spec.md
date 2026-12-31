# Spec Delta

## ADDED Requirements

### Requirement: Fixed read-only Bot API tool allowlist

For every AI turn in a private, group, or supergroup chat, the system SHALL expose exactly four built-in tools: `bot_api__get_chat`, `bot_api__get_chat_member_count`, `bot_api__get_chat_member`, and `bot_api__get_chat_administrators`. The system MUST NOT expose a generic Bot API dispatcher or any method that writes state, manages chat membership, uploads media, or reads updates (including `sendMessage`, `deleteMessage`, `banChatMember`, `setWebhook`, and `getUpdates`).

#### Scenario: AI turn in a group chat

- **WHEN** a group member sends a message that triggers an AI turn
- **THEN** the model receives the four built-in Bot API tools with static input schemas and no write-capable Bot API tools

#### Scenario: Request for an unlisted Bot API method

- **WHEN** the user asks the AI to delete a message or ban a member
- **THEN** no tool capable of that action is available and the AI responds without invoking a Bot API write method

### Requirement: Tool target chat is pinned by trusted turn context

The system MUST derive `chat_id` for every Bot API tool call from the trusted `AiTurnInput.chatId`, never from model-supplied arguments. Tool input schemas MUST NOT declare `chat_id`, `message_thread_id`, or free-form Bot API parameter objects; the only model-supplied parameter is an integer `user_id` for `bot_api__get_chat_member`. Extra keys in tool arguments MUST NOT change the target chat or the Bot API method called.

#### Scenario: Model attempts to target another chat

- **WHEN** the model calls `bot_api__get_chat` with an argument such as `{"chat_id": -100999}`
- **THEN** the call uses the current `AiTurnInput.chatId` and ignores the extra key

#### Scenario: Group member queries their own group

- **WHEN** a non-admin group member triggers `bot_api__get_chat_administrators`
- **THEN** the bot queries only the current group and returns the projected administrator list

### Requirement: Bot API tool results are projected and bounded

The system SHALL project each Bot API result to narrow fields (`getChat` → `id`, `type`, optional `title`/`username`; `getChatMemberCount` → `count`; `getChatMember` → `status`; `getChatAdministrators` → at most 20 entries of `status` and `user_id`). The system MUST NOT include `phone_number`, `file_id`, `custom_title`, or full `user` objects, and MUST cap each serialized tool result at 8000 characters using the shared tool-result guard.

#### Scenario: Large administrator list

- **WHEN** `getChatAdministrators` returns more than 20 administrators
- **THEN** the tool result contains at most 20 projected entries and does not exceed the 8000-character cap

### Requirement: Bot API tool failures are contained within the AI turn

The system MUST catch failures from every Bot API tool call and return a bounded tool result string instead of throwing, so the AI turn continues. For `BotApiError`, the result MUST include the error code and description. For unexpected errors, the system MUST report the error through `notifyError` with context `lib/bot-api-tools` and return a generic unavailable message.

#### Scenario: Bot API rejects a call

- **WHEN** `getChat` throws `BotApiError` with code 403
- **THEN** the tool returns a short string containing `403` and the description, and the AI turn produces a normal user-facing reply

#### Scenario: Unexpected tool execution error

- **WHEN** a Bot API tool throws a non-`BotApiError` exception
- **THEN** `notifyError("lib/bot-api-tools", error)` is called, the tool returns a generic unavailable string, and no raw exception reaches the user

### Requirement: Built-in tools share the existing per-turn tool budget

The system SHALL add the four built-in Bot API tools to the resolved MCP tools in `handleAiTurn` and enforce the existing 32-tool cap and 4-step cap across the combined set. The built-in tools MUST be included before MCP tools so MCP configuration cannot crowd them out, and tool names MUST remain unique.

#### Scenario: Maximum number of MCP tools configured

- **WHEN** MCP discovery returns 32 or more tools for an AI turn
- **THEN** all four built-in Bot API tools remain available, MCP tools fill only the remaining slots, and no duplicate names are passed to the model

#### Scenario: No MCP tools configured

- **WHEN** an AI turn has no enabled MCP servers
- **THEN** the four built-in Bot API tools are still passed to `chatCompletion`
