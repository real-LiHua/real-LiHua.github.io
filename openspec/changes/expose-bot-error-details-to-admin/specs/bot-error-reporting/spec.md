# Spec Delta

## ADDED Requirements

### Requirement: Complete error detail serialization

The bot MUST report every error to the administrator chat configured by `TSDOWN_ADMIN_CHAT_ID` with its full details: for `Error` values, `name`, `message`, `stack`, `cause`, and own properties (including non-enumerable and symbol keys); for non-`Error` values, the entire serialized value. Serialization MUST NOT fail on circular references, throwing getters, or deeply nested values.

#### Scenario: Error with custom properties and cause

- **WHEN** an `EndpointError` or `BotApiError` with `code`, `description`, `parameters`, and a chained `cause` reaches `notifyError`
- **THEN** the report sent to `TSDOWN_ADMIN_CHAT_ID` contains the error name, message, stack, every custom property, and the serialized cause

#### Scenario: Non-Error or circular value thrown

- **WHEN** a primitive or a circular object is thrown and reaches `notifyError`
- **THEN** the report contains the serialized value with circular references marked instead of throwing or showing only `description`

### Requirement: Chunked delivery to the administrator chat

The bot MUST send error reports to `TSDOWN_ADMIN_CHAT_ID` as sequential messages of at most 4096 characters each, splitting long reports instead of discarding details, with part numbering when more than one message is required. If the report exceeds the 20-message delivery cap, the final message MUST explicitly mark `[details truncated]`. Notification failures MUST NOT mask the original error or change any user-facing reply.

#### Scenario: Report exceeds 4096 characters

- **WHEN** an error's serialized details exceed the Telegram message limit
- **THEN** the bot sends multiple numbered messages to `TSDOWN_ADMIN_CHAT_ID`, each at most 4096 characters, whose combined payloads preserve the full details

#### Scenario: Admin notification fails

- **WHEN** `api.sendMessage` rejects while reporting an error
- **THEN** the original caller still receives its normal error handling or user-facing response

### Requirement: Coverage of all bot error paths

Every `catch` block in `src/bot/handlers/`, `src/bot/endpoints/`, and `src/bot/lib/` MUST report the caught error to the administrator chat via `notifyError`. This includes expected `EndpointError` rejections, AI model failures, corrupt conversation history, notification and confirmation-message failures, and membership check failures. User-facing AI failure replies MUST remain generic and admin reporting MUST NOT alter endpoint return values or thrown errors.

#### Scenario: Swallowed or expected error occurs

- **WHEN** the AI model call fails, stored conversation history is corrupt, a membership check throws, or an endpoint rejects invalid input
- **THEN** the caught error details are still sent to `TSDOWN_ADMIN_CHAT_ID`, while the user-facing response and thrown error remain unchanged
