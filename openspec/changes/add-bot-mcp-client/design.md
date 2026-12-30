# Design

## Context

The bot already handles Telegram AI conversation in `src/bot/handlers/message.ts` and calls the model through `src/bot/lib/ai.ts` (`@xsai/text` `generateText`/`chat`, no tools). Bot code runs in tgcloud's V8 isolate with only `sdk` (`db/api/fetch/cache/kv/tasks`) and bundled project modules; there is no stdio, no filesystem, no timers, and `sdk.fetch` is a limited HTTP interface (`src/bot/sdk.d.ts`). The project bundles bot dependencies with `vp pack` (`vite.config.ts`), so new npm code is possible when it is bundle-safe for the isolate.

See proposal.md for motivation. See `specs/bot-mcp-client/spec.md` for behavior requirements.

## Goals / Non-Goals

**Goals:**

- Add MCP client tool use to the existing AI conversation flow.
- Persist MCP server config in DB and manage it by bot commands with the scope/permission rules from the spec.
- Keep the first transport to remote Streamable HTTP MCP servers, tools only.
- Isolate MCP failures and bound cost/latency.

**Non-Goals:**

- MCP server exposure, stdio transport, MCP resources/prompts, subscriptions/SSE push.
- Generic agent framework, arbitrary user-supplied server URLs in chat messages, or automatic tool approval UI beyond configured allowlists.
- Website/Astro changes.

## Decisions

### 1. DB-backed config table

Add a `mcp_servers` table in `src/bot/schema.ts` (and migration via normal tgcloud schema flow). Proposed fields:

- `id` integer PK
- `scopeType` text (`personal` | `group`)
- `scopeId` integer (Telegram user id for personal; chat id for group)
- `name` text (operator label, unique per scope)
- `url` text (https endpoint)
- `enabled` integer boolean
- `headersJson` text nullable (JSON object of non-secret/secret headers as configured; stored because DB config was requested)
- `allowToolsJson` text nullable (JSON array of tool names; `null` means no tools exposed until explicitly set, default deny)
- `timeoutMs` integer
- `createdBy` integer (Telegram user id)
- `createdAt`/`updatedAt` integer

Rationale: matches the requested DB + commands model; scopes and permissions are queryable. Alternative: env JSON config was simpler but rejected by product decision. Alternative: separate `mcp_scope_*` tables adds indirection without benefit at this size.

Secret handling: DB storage is required for DB-managed config, so headers may contain secrets. The system MUST redact header values in command replies, logs, and errors; only presence/count is shown. Commands accept header values but never echo them back.

### 2. Command surface

Add `/mcp` command handling in `handlers/message.ts` (same parse/dispatch style as `/ai`, `/repl`).

Planned subcommands (minimal):

- `/mcp help`
- `/mcp list [personal|group]` - list configured servers for scope (no secrets)
- `/mcp add <personal|group> <name> <url>` - add disabled-by-default server
- `/mcp enable|disable <personal|group> <name>`
- `/mcp remove <personal|group> <name>`
- `/mcp allow <personal|group> <name> <tool,...|*>` - set allowlist (`*` explicit opt-in)
- `/mcp header <personal|group> <name> <Header-Name> <value>|-` - set/clear one header

Rationale: fits existing bot command UX and avoids a Mini App admin surface. Group scope commands are issued in the target group chat (chat id comes from message). Personal scope commands may be issued in private chat; global admin may target a scope by explicit id form (`/mcp list group:<chatId>` / `personal:<userId>`) for support. Alternative: interactive wizard/buttons adds state/complexity.

Permission check:

- personal scope target user == sender, unless sender is global admin.
- group scope requires current chat to be that group and sender to be group admin/creator (`api.getChatMember`), unless sender is global admin. Global admin may target explicit group id.

### 3. Scope resolution for AI turns

For each AI-eligible message:

- private chat: load enabled personal configs for `tgUserId`.
- group/supergroup: load enabled group configs for `chatId` and enabled personal configs for `tgUserId`; merge.

Dedup key: `serverId + ":" + toolName` after namespacing. Exposed tool name is namespaced for the model as `mcp__<scopeType>__<serverName>__<toolName>` (sanitized) to avoid collisions across servers/scopes; the mapping stores the real server/tool name for execution.

Rationale: merging personal+group in group chats matches the confirmed product rule; private stays personal-only. Dedup prevents duplicate tool definitions and ambiguous model choices. Alternative: prefer group over personal on conflict would hide user-configured tools unpredictably.

### 4. Minimal MCP client over `sdk.fetch` (adapter boundary)

Implement a small MCP client module (`src/bot/lib/mcp/client.ts`) using `sdk.fetch`:

- `initialize` JSON-RPC request with supported protocol version/capabilities.
- send `notifications/initialized` when required by negotiated flow.
- `tools/list` with cursor pagination.
- `tools/call` with arguments.
- capture `mcp-session-id` response header when present; keep in `cache` with short TTL and retry once with fresh initialize on session rejection.

Rationale: `sdk.fetch` lacks standard streaming/body APIs expected by `@modelcontextprotocol/client` transport; a narrow client covers required tools-only Streamable HTTP subset and keeps bundle/runtime risk low. The module exposes a transport-neutral interface (`listTools`, `callTool`) so it can be replaced by official SDK transport later if a spike proves `FetchLike` adaptation is safe.

Alternative considered: use `@modelcontextprotocol/client` `StreamableHTTPClientTransport` directly. Rejected for first implementation because it needs a `FetchLike`/Headers/Response adapter over `sdk.fetch` and runtime verification in the tgcloud isolate; kept as follow-up spike.

### 5. xsAI tool integration

`@xsai/text` `generateText` already accepts `tools`, `maxSteps`, and tool execution hooks. Map MCP tools to xsAI tools:

- `name`: namespaced model-visible name.
- `description`: MCP description plus small scope/server label.
- `inputSchema`: MCP JSON schema (passed through as JSON schema).
- `execute`: call MCP client `tools/call`, return bounded text/structured content.

`handleAIConversation` will load tool definitions before calling `chatCompletion`; `chatCompletion`/AI layer gains an optional `tools` parameter and bounded `maxSteps` (default 4). When no tools resolve, behavior remains unchanged.

Rationale: uses existing library capability instead of a custom agent loop. Alternative: manual tool loop gives more control but duplicates xsAI behavior.

### 6. Bounds and safety

- Default per MCP call timeout: 8000 ms (<= REPL/global handler budget headroom; configurable per server, capped).
- Tool result size cap: 8 KB text-equivalent injected into model context; larger results truncated with marker.
- Max tools exposed per turn: cap (e.g. 32) after dedupe/allowlist.
- Max tool steps: 4 per AI turn.
- Discovery cache: `cache` key by scope/server/config hash, TTL 300s; cache stores tool metadata only, not secrets.
- Error handling: MCP errors become tool error results (`isError`/text) or safe user fallback; `notifyError` receives redacted context.
- Allowlist default deny: newly added server exposes no tools until allowlist is set (or `*` explicitly chosen).

Rationale: limits isolate abuse, prompt bloat, and hanging requests in the V8 handler.

## Risks / Trade-offs

- [DB stores secrets for headers] -> redact all outputs/logs; document that env/secret indirection is preferred when platform supports it; never echo values.
- [Streamable HTTP spec edge cases over limited `sdk.fetch`] -> implement only required JSON-RPC POST + session header subset; add fixture tests; keep official-SDK adapter seam.
- [Tool calls add latency/cost to AI replies] -> tight timeout/maxSteps/result caps; no tools when no config.
- [Group admin status changes] -> check admin via `getChatMember` at command time; no cached authorization decision.
- [Model prompt injection via tool descriptions/results] -> treat tool output as untrusted data; namespace names; cap sizes; no secret-bearing tools by default.
- [Schema migration required] -> include migration/deploy steps in tasks; keep table additive.

## Migration Plan

1. Add `mcp_servers` table in `src/bot/schema.ts` and deploy schema migration (`tgcloud migrate --yes --local` / normal deploy flow).
2. Deploy bot code with commands disabled-safe when table empty.
3. Configure a server in test scope, set allowlist, verify with a read-only tool.
4. Rollback: disable server configs or revert code; table is additive and can remain unused.

## Open Questions

None. (Transport is constrained to remote Streamable HTTP by request; resources/prompts/SSE are out of scope by request.)
