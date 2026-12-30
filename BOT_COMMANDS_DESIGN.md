# Bot 命令系统设计（面向未来）

## 目标

- 命令新增/修改不改 dispatch 代码。
- 解析器可替换（regex / cac / 其他）而不触碰 handler。
- help 文本从注册表生成，消除常量漂移。
- 单元测试可针对注册表元数据。

## 结构

### 1. 命令注册表 `src/bot/lib/commands/registry.ts`

```ts
interface CommandDef {
  name: string; // "mcp"
  scope: "personal" | "group" | "auto"; // auto = 按管理员规则默认
  adminOnly?: boolean;
  subcommands?: Record<string, SubCommandDef>;
  handler: (ctx, args) => Promise<void>;
}
```

每个命令声明元数据，而非散落在 `if/switch`。

### 2. 解析器抽象

```ts
interface Parser {
  parse(text: string): ParsedCommand | null; // { name, sub, args[], options }
}
```

- 默认实现：现有正则（`RegexParser`）。
- 未来可加 `CacParser` 实现同一接口，配置切换，handler 不动。

### 3. 调度器（`handleMessage`）

查注册表 → 校验 scope/admin → 调 handler。新增命令只需注册，不改 dispatch。

### 4. 命令地图作为唯一事实源

- `BOT_COMMANDS.md`：人类可读版（已完成）。
- 可再加 `commands.json` 机器可读版，用于生成 help 文本和测试 fixture，避免手写 `MCP_HELP` 常量漂移。

## 迁移策略

1. 先抽出 `parseBotCommand` 为 `RegexParser` 实现 `Parser` 接口，行为不变。
2. 将 `/ai`、`/repl`、`/mcp`、`/tool`、`/clear`、`/help` 迁移为注册表条目。
3. help 文本从注册表生成，移除手写常量。
4. 未来引入 cac 时仅新增 `CacParser`，不改 handler。

## 代价

- 一次性重构 `message.ts` + `commands.ts`，约 2-3 天。
- 需保持现有测试通过。
- 需验证 tgcloud V8 isolate 兼容性（若引入 cac）。
