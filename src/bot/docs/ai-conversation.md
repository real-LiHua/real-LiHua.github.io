# AI 对话机器人

> 用户在私聊中给 bot 发文本，bot 调用外部 OpenAI 兼容模型并带上下文记忆地回复。

## 概览

- 入口：`src/bot/handlers/message.ts`。先处理“回复机器人通知消息 → 转为评论回复”的分支；未命中且为私聊时走 AI 对话。
- 模型调用：`src/bot/lib/ai.ts`，通过 `@xsai/text` + `@xsai/text-chat` 的 `generateText` 调用外部 OpenAI 兼容聊天端点；无内置 LLM。
- 系统提示词：`systemPrompt()` 内联在 `src/bot/lib/ai.ts`（站点助手角色，中文简洁回复）。

## bot 命令形式

- `/COMMAND`
- `/COMMAND@Li_Hua_bot`
- 不处理 `/COMMAND@其它bot`

## 处理流（`handlers/message.ts`）

1. 若消息是对机器人通知消息的回复：仅允许通知接收者本人，且通知类型为 `comment_reply`；校验正文后插入 `comments` 子评论并回执“✅ 已发布你的回复。”。
2. 否则仅处理 `private` 私聊；正文经 `normalizeBody`（非空、trim、长度 ≤ 1000）校验，不合法则忽略。
3. 命令（不调模型，直接回复）：`/ai on`、`/ai off`、`/ai clear`、`/ai help`/`/help`。命令仅接受 `/cmd` 或 `/cmd@Li_Hua_bot`，带其它 `@username` 的命令会被忽略。
4. AI 关闭时静默忽略。
5. 无配额检查。
6. 组装 `system + 历史 + 当前用户消息`，按 token 上限截断后调用模型。
7. 成功后保存“用户消息 + 助手回复”到会话历史，并发送回复（截断到 4096 字符）。
8. 模型调用失败时回复“❌ 暂时不可用，稍后再试。”（不向用户暴露错误细节）。`handlers/message` 顶层对未捕获异常调用 `notifyError("handlers/message", err)`。

## 数据表（`schema.ts`）

- `ai_conversations`：每个 `(chat_id, tg_user_id)` 一条会话，保存 `messages`（JSON 数组，元素为 `{ role: "user"|"assistant", content }`）、`model`、时间戳；索引 `idx_ai_conversations_chat_user(chat_id, tg_user_id)`。
- `ai_usage`：按 UTC 日期（`YYYY-MM-DD`）记录每用户调用次数 `count`；索引 `idx_ai_usage_user_date(tg_user_id, date)`。当前代码未启用配额逻辑，表作为预留。

## 环境变量

| 变量                     | 默认                        | 说明                                                  |
| ------------------------ | --------------------------- | ----------------------------------------------------- |
| `TSDOWN_OPENAI_API_KEY`  | (选填)                      | 外部模型 API 密钥；未配置时调用会失败并返回通用错误   |
| `TSDOWN_OPENAI_BASE_URL` | `https://api.openai.com/v1` | 聊天端点前缀（由 `@xsai/text-chat` 的 `chat()` 使用） |
| `TSDOWN_OPENAI_MODEL`    | `gpt-4o-mini`               | 默认模型                                              |
| `TSDOWN_ADMIN_CHAT_ID`   | (已有)                      | `notifyError` 的错误通知接收者                        |

## 已知边界

- 仅支持私聊文本；群聊、非文本消息不进入 AI 分支。
- 不支持 `/ai model` 切换模型（模型由环境变量固定）。
- 不支持函数调用/工具调用；历史只保存 `role` 与 `content`。
- 无自动重试；失败只返回通用提示。
