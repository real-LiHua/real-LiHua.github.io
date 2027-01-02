# Virtual bash tool on VFS — design

为 AI 对话提供一个“bash 形态”的工具，但**不是**真实 shell：无进程、无系统命令、无真实文件系统访问。命令在 tgcloud V8 isolate 内解释执行，底层只调用虚拟文件系统（`src/bot/lib/fs.ts`，见 `filesystem-design.md`）。

## 目标

- 让模型用熟悉的 `bash` 工具接口操作当前用户的虚拟文件系统（查看/读写/整理文件）。
- 复用现有 VFS：权限按 `ownerId`（Telegram user id）隔离，存储沿用 `fs_nodes + kv` 分层。

## 非目标（v1）

- 不执行真实系统命令、不启动进程、不访问宿主 FS/网络（网络已有单独 fetch/MCP 能力）。
- 不追求完整 POSIX bash 语义；不支持脚本、变量展开、子 shell、作业控制、交互式 TTY。
- 不提供 `sudo`/用户切换；所有操作固定为当前 `tgUserId`。

## 工具接口（接入 AI 对话）

新增 xsAI tool（与 `resolveBotApiTools` / MCP tools 一并传入 `handleAiTurn`）：

- `name`: `vfs_bash`（名称显式标注 vfs，避免模型当真实 bash）
- `description`: 明确写明“virtual shell over per-user VFS only; no real system commands/processes/network”.
- `inputSchema`:
  - `command: string`（必填）— 单行命令
  - `cwd?: string`（可选）— 工作目录，默认 `/`
- `execute` 返回字符串（截断到与现有 tool 一致的上限，如 8000 chars），内容为结构化文本：

```text
exit_code: <n>
cwd: <path>
stdout:
<...>
stderr:
<...>
```

`handleAiTurn` 组装工具时追加：`[...resolveBotApiTools(...), ...vfsTools, ...mcpTools]`，仍受 `MAX_TOOLS_PER_TURN`/现有 slice 策略约束。

## 执行模型

1. **解析**：按 shell-like argv 规则拆分 `command`（支持单双引号、反斜杠转义；不做 glob/变量/命令替换）。空命令返回 exit 0。
2. **cwd 解析**：`cwd` 归一化为绝对路径（相对路径基于输入 cwd），执行前验证为目录；不存在则返回 exit 1 + stderr。
3. **分发**：首 token 为命令名，查命令表；未知命令返回 `command not found`（exit 127）。
4. **执行**：调用对应 `fs.ts` 函数，捕获 `FsPathError` 映射为 stderr/exit code。
5. **限制**：单次命令同步完成；输出超过上限截断并标记 `[truncated]`。

v1 不支持 `|`、`>`/`>>`、`&&`/`||`、`;`、通配符。若检测到这些 token，直接报错并提示“v1 不支持 shell 语法，请拆成单条命令”（避免静默误执行）。

## v1 命令集（映射到 VFS）

| 命令 | 行为 | VFS 映射 |
| --- | --- | --- |
| `pwd` | 输出 cwd | 纯计算 |
| `ls [path]` | 列目录（默认 cwd）；`-l` 可选 | `readdir`/`stat` |
| `cat <path>` | 读文件为 UTF-8 文本；二进制提示不可打印 | `readFile` |
| `mkdir [-p] <path>` | 创建目录 | `mkdir` |
| `rmdir <path>` | 删除空目录 | `rmdir` |
| `rm [-r] [-f] <path>` | 删除文件/目录 | `rm`/`unlink` |
| `cp <src> <dst>` | 复制文件/目录 | `copy` |
| `mv <src> <dst>` | 移动/重命名 | `rename` |
| `touch <path>` | 不存在则创建空文件；存在则仅更新时间（可选） | `stat`/`writeFile` |
| `write <path>` | 受限替代重定向：从参数后续内容写入（或单独设计） | `writeFile` |
| `stat <path>` | 显示元数据 | `stat`/`lstat` |
| `ln -s <target> <path>` | 创建符号链接 | `symlink` |
| `readlink <path>` | 读取链接目标 | `readlink` |
| `echo [args...]` | 输出文本（不做重定向） | 纯计算 |
| `help` | 列出支持命令与限制 | 纯计算 |

> `write`/写文件接口需二选一：A) 仅通过单独 `vfs_write_file` 工具写入，`bash` 只读/管理；B) `bash` 支持 `write` 子命令或 heredoc 风格受限写入。v1 推荐 A，降低命令注入/解析复杂度。

## cwd 状态

VFS 本身无 cwd 概念。选项：

- **A（v1 推荐）**：无状态。每次调用传 `cwd`，默认 `/`；返回值带解析后的 `cwd`，模型自行在后续调用中传回。实现简单、无额外存储。
- **B**：按 `(chatId,tgUserId)` 持久化 cwd（`kv` 键 `fs:cwd:<chatId>:<tgUserId>`）。体验更像 shell，但引入状态与并发覆盖。

设计默认采用 A；若体验不足再升级为 B。

## 错误与安全

- 所有路径经 `normalizePath`/VFS 解析，禁止逃逸出 per-user 虚拟根（根即该用户命名空间 `/`）。
- `FsPathError` -> stderr + 非 0 exit code（`ENOENT`=1/2 类语义按命令定，`EINVAL`/`ELOOP`/`ENOTDIR` 等映射为 1，`command not found`=127）。
- 输出截断：stdout/stderr 合计不超过 `MAX_TOOL_RESULT_CHARS`。
- 文件读写受 VFS 现有限制（20MB、chunk/inline 分层）；`cat` 对大文件/二进制拒绝或截断。
- 不暴露真实环境变量、真实路径、进程信息。
- 命令名白名单；参数个数/格式校验，拒绝未知 flag（避免“看似支持”）。

## 与现有代码的集成点

- `src/bot/lib/fs.ts`：复用现有 API（无需改存储层）。
- `src/bot/lib/ai.ts`：新增 `resolveVfsTools(context)`（或 `resolveVfsBashTool`），在 `handleAiTurn` 中并入 `tools`。
- 新文件建议：`src/bot/lib/vfs-bash.ts`（解析 + 分发 + 格式化），测试可放 `scripts/` 或现有 vitest 约定。
- 文档：本文件；实现后补 `AGENTS`/命令说明仅当行为面向用户可见。

## 测试要点

- argv 解析：引号、空白、非法输入。
- 路径：相对/绝对、`..`、不存在、非目录 cwd。
- 命令：每个命令的成功/失败路径、未知命令、未知 flag。
- 安全：不支持的 shell 语法被拒绝；输出截断；仅当前 `tgUserId`。
- 集成：`handleAiTurn` 工具列表包含 `vfs_bash`（在 mock 下）。

## 待确认

- 写文件用 A（单独 `vfs_write_file` 工具）还是 B（bash 内 `write`/受限输入）？
- cwd 采用无状态 A 还是 kv 持久化 B？
- `cat` 对非 UTF-8/大文件的行为（拒绝 vs base64 vs 截断提示）。
- 是否需要 `find`/`grep`（纯内存遍历 VFS，需限制节点数/深度）。
