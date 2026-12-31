# Filesystem simulation on tgcloud — design

tgcloud has no filesystem at runtime (no `fs`, no npm packages). This document designs
a POSIX-ish filesystem layered on top of the tgcloud `db` (SQLite) and `kv` store.

## Constraints (from tgcloud)

- No timers, no fs, no npm. Only `sdk` + project modules.
- `db`: SQLite with query builder; `blob()` columns round-trip `Uint8Array`.
- `kv`: persistent JSON store, values ≤ 64 KB, keys ≤ 128 chars, atomic ops (`add`/`compareAndSwap`).
- `cache`: volatile, optional accelerator only.
- Bot API file upload ≤ 50 MB/file, download ≤ 20 MB via `getFileContent`.
- Tasks: at most 10 enqueues/run, at most 24 h ahead, at most once.

## Data model (DB)

`tgcloud/schema.js`:

```js
export const fsNodes = table("fs_nodes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  parentId: integer("parent_id"),            // null = root; logical, no FK
  name: text("name").notNull(),             // single path segment, no '/'
  type: text("type").notNull(),             // 'dir' | 'file' | 'symlink'
  ownerId: integer("owner_id").notNull(),   // tg user id (tenant scoping)
  size: integer("size").default(0),         // bytes for files
  mime: text("mime"),
  mode: integer("mode").default(0o644),     // unix-ish perms
  createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(unixepoch())`),
  updatedAt: integer("updated_at", { mode: "timestamp" }).default(sql`(unixepoch())`),
  storage: text("storage"),                 // 'inline' | 'chunks' | 'telegram'
  chunkCount: integer("chunk_count").default(0),
  telegramFileId: text("telegram_file_id"), // for 'telegram' storage
  symlinkTarget: text("symlink_target"),    // for 'symlink'
});
```

Indexes: `uniqueIndex` on `(ownerId, parentId, name)`; index on `(ownerId, parentId)`.

Path resolution is done in app code (split on `/`, normalize `.`/`..`, resolve
symlinks with a depth cap of 40 and cycle detection).

## Content storage tiers

| Size          | Storage    | Where bytes live                                          |
| ------------- | ---------- | --------------------------------------------------------- |
| ≤ 64 KB       | `inline`   | `kv` key `fs:content:<id>` (single JSON-safe base64 str) |
| 64 KB – 10 MB | `chunks`   | `kv` keys `fs:chunk:<id>:<seq>` (seq zero-padded 6 digits)|
| 10 MB – 20 MB | `telegram` | uploaded via `api.sendDocument`, id in `telegramFileId`    |
| > 20 MB       | rejected   | (Bot API download cap); suggest splitting or external URL  |

All bytes are base64-encoded for kv (kv forbids `Uint8Array`). Chunk size 60 000
bytes before base64 (~80 KB encoded, under 64 KB? base64 expands 4/3; use 48 000
raw bytes → 64 000 encoded to stay under the 64 KB limit).

## Operations (lib/fs.js)

- `resolve(path, ctx)` → node or `ENOENT`.
- `stat`, `readdir`, `mkdir` (recursive flag), `rmdir` (must be empty unless recursive).
- `readFile` → `Uint8Array` (concatenate chunks / download telegram file).
- `writeFile` → choose tier by size; on overwrite, delete old chunks/file first.
- `unlink`, `rename` (same-owner; cross-owner denied), `copy` (deep copy of subtree).
- `chmod` updates `mode`.

Atomicity: metadata writes are single SQL statements; multi-step ops (write then
update node) are not transactional. On partial failure, a cleanup task sweeps
orphan chunks (`fs_nodes` missing for a `fs:chunk:*` key) via `kv.list({prefix})`.

## Concurrency

- Per-file write lock: `kv.compareAndSwap('fs:lock:<id>', null, token)`; release
  by `compareAndSwap(..., token, null)`. Locks have a `ttl` (e.g. 30 s) so a
  crashed run doesn't deadlock.
- Directory mutations (create/delete/rename child) lock the parent node id.

## Multi-tenancy

Every node carries `ownerId`. All queries filter by `ownerId`. A "shared" flag
column (`shared: boolean`) MAY expose a subtree read-only to others; writes still
owner-only. Path roots: `/` is per-user; cross-user access only via explicit
shares.

## Symlinks

`type='symlink'`, `symlinkTarget` holds the (possibly relative) target. Resolution
caps depth at 40 and detects cycles (`ENLOOP`). `readlink` returns the raw target.

## Garbage collection

- A scheduled task `fsGc` (daily) lists `fs:chunk:*` and `fs:content:*` keys and
  deletes any whose node id no longer exists in `fs_nodes`.
- On `unlink` of a telegram-stored file, call `api.deleteMessage`? Files sent as
  documents to a chat cannot be deleted by bot unless stored in a private channel
  owned by the bot. Design: keep an internal channel id (`FS_STORAGE_CHAT_ID` env
  via kv/config) where files are uploaded; deletion uses `deleteMessage`. If not
  configured, telegram-stored files are never reclaimed (acceptable for v1).

## Size accounting

`fs_nodes.size` for files; directories sum on demand (cached in `cache` with
short ttl, invalidated on writes under that path). Optional per-user quota stored
in a `fs_quota` table; `writeFile` checks before accepting.

## Mini App surface

Endpoint `fs/*` (e.g. `fsList`, `fsRead`, `fsWrite`) exposes operations to the
front-end, authenticated via `ctx.initData.user`. Binary upload/download goes
through endpoints returning base64 (small) or Telegram file URLs (large).

## Storage budget & fallback

tgcloud 的 DB 配额未知。为应对 DB 极小的情况：

- **内容早已离开 DB**（kv / Telegram），DB 仅存元数据；单条元数据行 ~几百字节，1 MB DB ≈ 数千节点。
- **配额探测**：部署前用批量插入测实际上限；记录到 `kv` 键 `fs:quota:db_bytes` 供运行时参考。
- **DB 太小时的回退模式**（kv-only）：
  - 节点元数据存为 kv 值 `fs:node:<id>`（JSON，≤64 KB）。
  - 目录索引存为 kv 值 `fs:dir:<parentId>`（子节点 id+name 数组），更新用 `compareAndSwap`。
  - 路径→id 映射存 `fs:path:<ownerId>:<normalizedPath>`。
  - 放弃 SQL 查询/排序能力，换取不依赖 DB 配额；`readdir` 退化为索引读取。
  - 初始化时探测 DB 配额，低于阈值（如 2 MB）自动启用 kv-only 模式，避免双写。

## Open questions

- DB size limits on tgcloud (unknown) — if small, use kv-only fallback above.
- Whether `blob()` columns survive deploy/migrate cleanly — verify with a spike
  before relying on `inline` tier; fall back to base64 text column.
- Concurrency of `kv.list` pagination under heavy write load.
