# Spec Delta

## Purpose

Define how the bot uses configured remote MCP servers as tools during existing Telegram AI conversations, including scope, permissions, and safety boundaries.

## ADDED Requirements

### Requirement: MCP servers are configured per conversation scope

The system SHALL store MCP server configuration in bot-managed persistent data for two scopes: a personal scope owned by one Telegram user and a group scope owned by one group chat. Each configuration entry MUST identify the target scope, the remote server endpoint, whether it is enabled, and an optional tool allowlist.

#### Scenario: Personal scope configuration is stored

- **WHEN** an authorized user adds or updates an MCP server configuration for their personal scope
- **THEN** the configuration is persisted for that Telegram user and is available to later AI conversations in that personal scope

#### Scenario: Group scope configuration is stored

- **WHEN** an authorized group administrator adds or updates an MCP server configuration for a group chat
- **THEN** the configuration is persisted for that group chat and is available to later AI conversations in that group scope

### Requirement: MCP configuration commands enforce scope permissions

The system SHALL provide bot commands for managing MCP server configuration. A user MUST be allowed to manage only their own personal scope. A group scope MUST be manageable only by an administrator of that group chat. The bot global administrator MUST be allowed to manage any personal or group scope.

#### Scenario: User manages own personal scope

- **WHEN** a user issues an MCP management command for their own personal scope
- **THEN** the system accepts the command and applies the requested configuration change

#### Scenario: Non-admin cannot manage group scope

- **WHEN** a user who is not an administrator of the group chat and is not the bot global administrator issues an MCP management command for that group scope
- **THEN** the system rejects the command and does not change the group configuration

#### Scenario: Group administrator manages group scope

- **WHEN** a group administrator issues an MCP management command for that group chat
- **THEN** the system accepts the command and applies the requested group configuration change

#### Scenario: Bot global administrator manages any scope

- **WHEN** the bot global administrator issues an MCP management command for a personal or group scope
- **THEN** the system accepts the command and applies the requested configuration change

### Requirement: AI conversation resolves MCP tools by scope

The system SHALL resolve MCP tool availability for each existing Telegram AI conversation from enabled MCP server configurations in the effective scope. Private chat MUST use only the speaking user's personal scope. Group or supergroup chat MUST use the group's scope merged with the speaking user's personal scope. When the same MCP tool is available from both scopes, the system MUST expose it only once.

#### Scenario: Private chat uses personal scope

- **WHEN** a user sends an AI conversation message in a private chat and only their personal scope has enabled MCP servers
- **THEN** the AI conversation may use tools from that personal scope

#### Scenario: Group chat merges group and personal scope

- **WHEN** a user sends an AI conversation message in a group or supergroup where the group scope and the user's personal scope both have enabled MCP servers
- **THEN** the AI conversation may use the deduped set of tools from both scopes

#### Scenario: Private chat does not use group scope

- **WHEN** a user sends an AI conversation message in a private chat
- **THEN** the AI conversation does not use MCP server configurations from any group scope

### Requirement: MCP tools are available to users in the effective scope

The system SHALL allow any user whose AI conversation runs in an effective scope with enabled MCP tools to trigger those tools through the normal AI conversation flow. The system MUST NOT require the user to be the scope's configuration manager to trigger a configured tool.

#### Scenario: Group member triggers a group-configured tool

- **WHEN** a non-admin group member sends an AI conversation message in a group with an enabled group MCP tool
- **THEN** the AI conversation may invoke that tool as part of generating the reply

### Requirement: MCP client uses remote Streamable HTTP tool calls

The system SHALL connect to configured MCP servers using remote Streamable HTTP transport. For an enabled server, the system MUST be able to discover available tools and invoke a selected tool call needed by the AI conversation. The system MUST NOT require stdio MCP servers, resources, prompts, or subscription flows for this capability.

#### Scenario: Enabled server exposes a tool to AI conversation

- **WHEN** an enabled configured MCP server advertises a tool through MCP tool discovery
- **THEN** the system makes that tool available to the AI conversation for the effective scope, subject to allowlist rules

#### Scenario: AI conversation invokes an MCP tool

- **WHEN** the model selects an available MCP tool during an AI conversation turn
- **THEN** the system calls the MCP server tool over Streamable HTTP and provides the tool result back to the model for the same turn

### Requirement: MCP tool exposure and execution are bounded

The system MUST expose only enabled tools that are permitted by configuration. The system MUST apply limits to MCP tool discovery and tool execution, including a per-call timeout, a bounded tool result size, and a bounded number of tool-call steps per AI turn. Secrets used for MCP server access MUST NOT be revealed to Telegram users or written into logs.

#### Scenario: Disallowed tool is not exposed

- **WHEN** an MCP server advertises a tool that is not permitted by the server configuration
- **THEN** the system does not expose that tool to the AI conversation

#### Scenario: Tool call exceeds time limit

- **WHEN** an MCP tool call does not complete within the configured execution limit
- **THEN** the system stops that tool call and the AI conversation continues with a safe failure result instead of hanging

#### Scenario: Tool result exceeds size limit

- **WHEN** an MCP tool returns a result larger than the allowed size
- **THEN** the system truncates or summarizes the result to the bounded size before using it in the AI conversation

#### Scenario: Secret is not leaked by failure

- **WHEN** an MCP configuration or MCP request fails
- **THEN** user-visible replies and logs omit configured secrets such as authorization headers or tokens

### Requirement: MCP failures do not break AI conversation

The system SHALL isolate MCP configuration, discovery, and tool execution failures from the normal AI conversation flow. A failure affecting one MCP server MUST NOT prevent unrelated AI replies from being produced when the conversation can continue without that server.

#### Scenario: One server fails during discovery

- **WHEN** one configured MCP server fails during tool discovery and another configured server succeeds
- **THEN** the AI conversation still receives tools from the successful server

#### Scenario: Tool call fails during a turn

- **WHEN** an MCP tool call fails during an AI conversation turn
- **THEN** the system returns a safe tool error to the model or user flow and does not crash the message handler
