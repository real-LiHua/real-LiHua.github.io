# Tasks

## 1. Data model and config

- [ ] 1.1 Add `mcp_servers` (and only if needed, minimal supporting state) to `src/bot/schema.ts` for personal/group scope, endpoint, enabled flag, allowlist, timeout, redacted header storage metadata, and audit fields; verify schema types/build checks pass for the bot package.
- [ ] 1.2 Add a DB/config access module under `src/bot/lib/` for creating, updating, listing, deleting, and resolving enabled MCP server configs by scope; verify unit tests cover personal/group scope CRUD rules and default-deny allowlist behavior.

## 2. MCP client and tool mapping

- [ ] 2.1 Implement a minimal Streamable HTTP MCP client module using `sdk.fetch` that supports initialize, tool discovery, and tool invocation with session-header handling; verify unit tests cover success, JSON-RPC error, session retry/refresh, and timeout paths with stubbed fetch.
- [ ] 2.2 Implement MCP tool-to-xsAI mapping and result/limit guards (namespaced tool names, allowlist filtering, dedupe key, max tools, max steps budget input, result truncation, secret redaction); verify unit tests cover dedupe, disallowed-tool exclusion, truncation, and redacted error output.

## 3. Bot commands and permissions

- [ ] 3.1 Add `/mcp` command parsing/dispatch in `src/bot/handlers/message.ts` (or a dedicated handler module) for list/add/enable/disable/remove/allow/header/help; verify unit/handler tests cover command parsing and user-visible responses without secret echo.
- [ ] 3.2 Enforce scope authorization: personal scope owner or global admin, group scope group-admin/creator or global admin (via `getChatMember` for group checks); verify tests cover allowed and rejected personal/group/global-admin cases.

## 4. AI conversation integration

- [ ] 4.1 Extend the AI call path (`src/bot/lib/ai.ts` and `handlers/message.ts`) to resolve effective MCP tools for private/group conversations (private=personal only; group=group+personal deduped) and pass them to the model when present; verify tests cover no-config unchanged behavior, personal scope, and group+personal merge/dedupe.
- [ ] 4.2 Handle MCP discovery/tool failures safely (per-server isolation, bounded timeout/result/steps, no secret leakage, no handler crash); verify tests cover one-server-fails-others-succeed and tool-call failure returning a safe result.

## 5. Packaging and integration checks

- [ ] 5.1 Register any new bot modules in the build/package flow as needed and run the smallest relevant checks (`vp check` for touched files scope as applicable, relevant `vp test`/`vpx --test` bot unit tests, `vpr pack`); verify pack succeeds and `tgcloud` module checks stay within limits.
- [ ] 5.2 Run `openspec validate add-bot-mcp-client --strict` and fix any spec formatting issues; verify the change validates cleanly.

## Workflow follow-up

- Apply the schema migration and deploy the bot to a test environment before enabling a real MCP server.
- Smoke-test with a read-only remote Streamable HTTP MCP server in personal and group scopes (including group-admin-only config and non-admin tool use).
- Archive the change after implementation and review requirements are satisfied.
