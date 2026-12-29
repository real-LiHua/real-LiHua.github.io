# Spec Delta

## Purpose

Lets the bot administrator run ad-hoc JavaScript against the bot runtime from Telegram to inspect or repair live state without a redeploy.

## ADDED Requirements

### Requirement: Admin-only `/repl` authorization

The bot MUST execute `/repl <code>` only when `message.from.id` equals the finite, non-zero administrator chat ID configured by `TSDOWN_ADMIN_CHAT_ID`, regardless of chat type. For any other sender, the bot MUST reply with a permission error in the originating chat and MUST NOT execute the supplied code or route it to the AI conversation.

#### Scenario: Admin invokes `/repl` in any chat

- **WHEN** a message `/repl 1 + 1` is sent with `from.id` equal to `TSDOWN_ADMIN_CHAT_ID`
- **THEN** the code is executed and its result is delivered to the admin chat

#### Scenario: Non-admin invokes `/repl`

- **WHEN** a message `/repl await db.run("DELETE FROM comments")` is sent with `from.id` different from `TSDOWN_ADMIN_CHAT_ID`
- **THEN** the bot replies with a permission error in the originating chat and no code is executed

#### Scenario: Admin chat ID is not configured

- **WHEN** `TSDOWN_ADMIN_CHAT_ID` is unset or not a finite non-zero number and `/repl` is sent
- **THEN** no code is executed and the sender receives a permission error

### Requirement: Async JavaScript execution with SDK bindings

The bot MUST execute the code following `/repl` as an asynchronous JavaScript function body that supports `await`, expressions, and statements, with `api`, `db`, `fetch`, `cache`, `kv`, `tasks`, `message`, `chatId`, and `tgUserId` bound in scope. The result of an expression or an explicit `return` MUST be the function's resolved value.

#### Scenario: Expression with awaited SDK call

- **WHEN** admin sends `/repl await api.getMe()`
- **THEN** the code resolves with the `api.getMe()` result and that result is serialized and sent

#### Scenario: Statements with explicit return

- **WHEN** admin sends `/repl const x = await db.$count(comments); return { count: x };`
- **THEN** the code executes both statements and returns the object `{ count: ... }`

### Requirement: Result serialization

The bot MUST serialize script results as text: strings verbatim, `undefined` as `undefined`, other primitives via string conversion, and objects/arrays as pretty-printed JSON that handles circular references and bigints without throwing.

#### Scenario: Circular or bigint result

- **WHEN** the script returns a self-referencing object containing a bigint
- **THEN** serialization produces JSON with the circular reference and bigint marked without throwing

### Requirement: Chunked delivery to admin chat

The bot MUST send the serialized result to the chat configured by `TSDOWN_ADMIN_CHAT_ID` in sequential messages of at most 4096 characters each, numbered by part when split. If delivery would exceed 20 messages, the final message MUST explicitly mark `[details truncated]`.

#### Scenario: Long result

- **WHEN** the script returns a 9000-character string
- **THEN** the admin chat receives numbered messages of at most 4096 characters whose combined content preserves the string

### Requirement: Script error handling

When script compilation or execution fails (including runtime errors thrown by the script or by an awaited SDK call), the bot MUST reply with a concise error in the originating chat and MUST report full error details to `TSDOWN_ADMIN_CHAT_ID` through the existing error reporter.

#### Scenario: Script throws an error

- **WHEN** admin sends `/repl throw new Error("boom")`
- **THEN** the originating chat receives a concise failure reply and the admin chat receives the full error report containing `boom`

#### Scenario: Awaited SDK call rejects

- **WHEN** admin sends `/repl await api.sendMessage({ chat_id: 1, text: "x" })` and the API call rejects
- **THEN** the originating chat receives a concise failure reply and the admin chat receives the full report containing the API error
