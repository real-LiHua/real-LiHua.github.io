import { index, integer, table, text } from "sdk/db";

// Your database tables go here as named exports. Deploying this file registers the
// Schema; applying the changes (a migration) updates the database.

export const comments = table(
  "comments",
  {
    authorLogin: text("author_login"),
    avatarUrl: text("avatar_url"),
    body: text("body").notNull(),
    createdAt: integer("created_at").notNull(),
    id: integer("id").primaryKey({ autoIncrement: true }),
    nickname: text("nickname").notNull(),
    parentId: integer("parent_id"),
    slug: text("slug").notNull(),
    tgUserId: integer("tg_user_id").notNull(),
  },
  (columns) => ({
    slugCreatedIdx: index("idx_comments_slug_created").on(columns.slug, columns.createdAt),
  }),
);

export const commentReactions = table(
  "comment_reactions",
  {
    commentId: integer("comment_id").notNull(),
    createdAt: integer("created_at").notNull(),
    id: integer("id").primaryKey({ autoIncrement: true }),
    reaction: text("reaction").notNull(),
    tgUserId: integer("tg_user_id").notNull(),
  },
  (tb) => ({
    commentReactionIdx: index("idx_comment_reactions_comment").on(tb.commentId, tb.tgUserId),
  }),
);

// 用户对“评论回复通知”的开关设置（可选，默认开启）。一行对应一个 Telegram 用户。
export const commentUpvotes = table(
  "comment_upvotes",
  {
    commentId: integer("comment_id").notNull(),
    createdAt: integer("created_at").notNull(),
    id: integer("id").primaryKey({ autoIncrement: true }),
    tgUserId: integer("tg_user_id").notNull(),
  },
  (columns) => ({
    upvoteIdx: index("idx_comment_upvotes_comment").on(columns.commentId, columns.tgUserId),
  }),
);

export const commentNotificationSettings = table("comment_notification_settings", {
  createdAt: integer("created_at").notNull(),
  enabled: integer("enabled").notNull().default(1),
  tgUserId: integer("tg_user_id").primaryKey(),
  updatedAt: integer("updated_at").notNull(),
});

// 机器人发出的通知消息与原始评论的映射。用于“直接回复通知消息即回复评论”：
// 用户回复机器人的那条消息时，通过 message_id + chat_id 查到对应的 comment_id，
// 从而把回复作为该评论的子评论写入。type 字段预留给未来其他通知类型，避免冲突。
export const notificationMessages = table(
  "notification_messages",
  {
    chatId: integer("chat_id").notNull(),
    commentId: integer("comment_id").notNull(),
    createdAt: integer("created_at").notNull(),
    id: integer("id").primaryKey({ autoIncrement: true }),
    messageId: integer("message_id").notNull(),
    slug: text("slug").notNull(),
    tgUserId: integer("tg_user_id").notNull(),
    type: text("type").notNull().default("comment_reply"),
  },
  (columns) => ({
    msgIdx: index("idx_notification_messages_msg").on(columns.messageId, columns.chatId),
  }),
);

// AI 对话机器人：每 (chat_id, tg_user_id) 一条活跃会话，滚动保留最近历史。
export const aiConversations = table(
  "ai_conversations",
  {
    chatId: integer("chat_id").notNull(),
    createdAt: integer("created_at").notNull(),
    id: integer("id").primaryKey({ autoIncrement: true }),
    messages: text("messages").notNull().default("[]"),
    model: text("model").notNull().default("gpt-4o-mini"),
    tgUserId: integer("tg_user_id").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (columns) => ({
    chatUserIdx: index("idx_ai_conversations_chat_user").on(columns.chatId, columns.tgUserId),
  }),
);

// AI 每日配额：按 UTC 日期统计每用户调用次数。
export const aiUsage = table(
  "ai_usage",
  {
    count: integer("count").notNull().default(0),
    // "YYYY-MM-DD"（UTC）
    date: text("date").notNull(),
    tgUserId: integer("tg_user_id").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (columns) => ({
    userDateIdx: index("idx_ai_usage_user_date").on(columns.tgUserId, columns.date),
  }),
);

// MCP 服务器配置：按作用域（personal/group）持久化远程 Streamable HTTP MCP server。
export const mcpServers = table(
  "mcp_servers",
  {
    allowToolsJson: text("allow_tools_json"),
    createdAt: integer("created_at").notNull(),
    createdBy: integer("created_by").notNull(),
    enabled: integer("enabled").notNull().default(0),
    headersJson: text("headers_json"),
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    scopeId: integer("scope_id").notNull(),
    scopeType: text("scope_type").notNull(),
    timeoutMs: integer("timeout_ms").notNull().default(8000),
    updatedAt: integer("updated_at").notNull(),
    url: text("url").notNull(),
  },
  (columns) => ({
    scopeIdx: index("idx_mcp_servers_scope").on(columns.scopeType, columns.scopeId),
    scopeNameIdx: index("idx_mcp_servers_scope_name").on(
      columns.scopeType,
      columns.scopeId,
      columns.name,
    ),
  }),
);
