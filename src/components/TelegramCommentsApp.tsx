import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { getTelegram } from "@/lib/telegram";

type Source = "github" | "telegram";

interface CommentItem {
  id: number;
  slug: string;
  authorLogin: string;
  avatarUrl?: string;
  body: string;
  createdAt: number;
  parentId?: number | null;
  source: Source;
  isOwn: boolean;
  upvoteCount?: number;
  viewerHasUpvoted?: boolean;
  replies: CommentItem[];
}

interface ServerlessWebApp {
  initData?: string;
  Serverless?: {
    call: (
      name: string,
      input: Record<string, unknown>,
      callback: (err: { message?: string } | null, result?: unknown) => void,
    ) => void;
  };
}

function escapeHtml(unsafe: string): string {
  return unsafe
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderMarkdown(body: string): string {
  if (typeof body !== "string") {
    return "";
  }
  let html: string;
  try {
    html = marked.parse(escapeHtml(body)) as string;
  } catch {
    return escapeHtml(body);
  }
  const tmp = document.createElement("div");
  tmp.innerHTML = html;
  for (const script of tmp.querySelectorAll("script")) {
    script.remove();
  }
  for (const el of tmp.querySelectorAll("*")) {
    for (const attr of el.attributes) {
      if (attr.name.toLowerCase().startsWith("on")) {
        el.removeAttribute(attr.name);
      }
    }
  }
  for (const a of tmp.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const href = a.getAttribute("href") ?? "";
    if (/^javascript:/i.test(href)) {
      a.removeAttribute("href");
    }
  }
  return tmp.innerHTML;
}

function formatTime(createdAt: number): string {
  const date = new Date((createdAt ?? 0) * 1000);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleString("zh-CN");
}

function nest(items: CommentItem[]): CommentItem[] {
  const byId = new Map<number, CommentItem>();
  for (const item of items) {
    byId.set(item.id, { ...item, replies: [] });
  }
  const roots: CommentItem[] = [];
  for (const item of byId.values()) {
    if (item.parentId && byId.has(item.parentId)) {
      byId.get(item.parentId)!.replies.push(item);
    } else {
      roots.push(item);
    }
  }
  const sortRec = (arr: CommentItem[]): CommentItem[] => {
    const sorted = arr.toSorted(
      (left, right) => left.createdAt - right.createdAt || left.id - right.id,
    );
    for (const item of sorted) {
      item.replies = sortRec(item.replies);
    }
    return sorted;
  };
  return sortRec(roots);
}

function callEndpoint<T>(
  tg: ServerlessWebApp,
  name: string,
  input: Record<string, unknown>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const serverless = tg.Serverless;
    if (!serverless || typeof serverless.call !== "function") {
      reject(new Error("Serverless API unavailable"));
      return;
    }
    serverless.call(name, input, (err, result) => {
      if (err) {
        reject(new Error(err.message || "endpoint error"));
      } else {
        resolve((result ?? {}) as T);
      }
    });
  });
}

function getServerlessWebApp(): ServerlessWebApp | null {
  const tg = getTelegram() as unknown as ServerlessWebApp | null;
  if (tg && tg.initData && tg.Serverless?.call) {
    return tg;
  }
  return null;
}

async function waitForTelegram(): Promise<ServerlessWebApp | null> {
  const existing = getServerlessWebApp();
  if (existing) {
    return existing;
  }
  if (!document.documentElement.classList.contains("telegram")) {
    return null;
  }
  for (let i = 0; i < 30; i += 1) {
    await new Promise<void>((resolve) => window.setTimeout(resolve, 100));
    const tg = getServerlessWebApp();
    if (tg) {
      return tg;
    }
  }
  return null;
}

function Avatar({ url, name }: { url?: string; name: string }) {
  if (url) {
    return (
      <img src={url} alt="" loading="lazy" className="size-9 rounded-full object-cover bg-muted" />
    );
  }
  return (
    <div className="size-9 rounded-full bg-muted text-muted-foreground grid place-items-center text-xs font-medium">
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
}

function CommentBody({ body }: { body: string }) {
  const html = useMemo(() => renderMarkdown(body), [body]);
  return (
    <div
      className="prose prose-sm dark:prose-invert max-w-none break-words"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function ReplyRow({ item }: { item: CommentItem }) {
  return (
    <div className="py-3">
      <div className="flex gap-3">
        <Avatar url={item.avatarUrl} name={item.authorLogin} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-sm font-medium text-foreground">{item.authorLogin}</span>
            <span className="text-xs text-muted-foreground">{formatTime(item.createdAt)}</span>
            <span className="text-xs text-muted-foreground">
              {item.source === "github" ? "GitHub" : "Telegram"}
            </span>
          </div>
          <div className="mt-1">
            <CommentBody body={item.body} />
          </div>
        </div>
      </div>
    </div>
  );
}

function CommentCard({
  item,
  tg,
  slug,
  onRefresh,
}: {
  item: CommentItem;
  tg: ServerlessWebApp;
  slug: string;
  onRefresh: () => Promise<void>;
}) {
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyValue, setReplyValue] = useState("");
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(item.body);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const submitReply = async () => {
    const text = replyValue.trim();
    if (!text) {
      return;
    }
    setBusy(true);
    try {
      await callEndpoint(tg, "commentsAdd", { body: text, parentId: item.id, slug });
      setReplyValue("");
      setReplyOpen(false);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    const text = editValue.trim();
    if (!text) {
      return;
    }
    setBusy(true);
    try {
      await callEndpoint(tg, "commentsEdit", { body: text, id: item.id });
      setEditing(false);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      await callEndpoint(tg, "commentsDelete", { id: item.id });
      await onRefresh();
    } finally {
      setBusy(false);
      setConfirmDelete(false);
    }
  };

  const upvote = async () => {
    setBusy(true);
    try {
      await callEndpoint(tg, "commentsUpvote", { commentId: item.id, slug });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-4">
      <div className="flex gap-3">
        <Avatar url={item.avatarUrl} name={item.authorLogin} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-sm font-medium">{item.authorLogin}</span>
            <span className="text-xs text-muted-foreground">{formatTime(item.createdAt)}</span>
            <span className="text-xs text-muted-foreground">
              {item.source === "github" ? "GitHub" : "Telegram"}
            </span>
          </div>
          <div className="mt-2">
            {editing ? (
              <div className="space-y-2">
                <Textarea
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  rows={3}
                />
                <div className="flex gap-2 justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditing(false);
                      setEditValue(item.body);
                    }}
                  >
                    取消
                  </Button>
                  <Button type="button" size="sm" onClick={saveEdit} disabled={busy}>
                    保存
                  </Button>
                </div>
              </div>
            ) : (
              <CommentBody body={item.body} />
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={item.viewerHasUpvoted ? "secondary" : "ghost"}
              size="sm"
              onClick={upvote}
              disabled={busy}
            >
              ↑ {item.upvoteCount ?? 0}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setReplyOpen((v) => !v)}>
              回复
            </Button>
            {item.isOwn ? (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditing((v) => !v)}
                >
                  编辑
                </Button>
                {confirmDelete ? (
                  <span className="inline-flex items-center gap-2">
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={remove}
                      disabled={busy}
                    >
                      确认删除
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmDelete(false)}
                      disabled={busy}
                    >
                      取消
                    </Button>
                  </span>
                ) : (
                  <Button type="button" variant="ghost" size="sm" onClick={remove} disabled={busy}>
                    删除
                  </Button>
                )}
              </>
            ) : null}
          </div>

          {item.replies.length > 0 ? (
            <div className="mt-3 border-l pl-4">
              {item.replies.map((reply) => (
                <ReplyRow key={`${reply.source}-${reply.id}`} item={reply} />
              ))}
            </div>
          ) : null}

          <div className="mt-3">
            <Textarea
              placeholder="回复…"
              value={replyValue}
              onChange={(e) => setReplyValue(e.target.value)}
              rows={1}
              className="min-h-9 resize-none"
              onFocus={() => setReplyOpen(true)}
            />
            {replyOpen || replyValue.trim() ? (
              <div className="mt-2 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setReplyOpen(false);
                    setReplyValue("");
                  }}
                >
                  取消
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={submitReply}
                  disabled={busy || !replyValue.trim()}
                >
                  发送回复
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </Card>
  );
}

export default function TelegramCommentsApp({ slug }: { slug: string }) {
  const [tg, setTg] = useState<ServerlessWebApp | null>(null);
  const [status, setStatus] = useState("正在加载评论…");
  const [items, setItems] = useState<CommentItem[]>([]);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [notify, setNotify] = useState(true);
  const [composerVisible, setComposerVisible] = useState(false);
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const refresh = useCallback(
    async (client: ServerlessWebApp) => {
      const [gh, tgRes] = await Promise.allSettled([
        callEndpoint<{ items: any[] }>(client, "githubComments", { slug }),
        callEndpoint<{ items: any[] }>(client, "commentsList", { slug }),
      ]);

      const ghItems: CommentItem[] =
        gh.status === "fulfilled"
          ? (gh.value.items ?? []).map((item) => ({
              ...item,
              isOwn: false,
              parentId: null,
              replies: [],
              source: "github" as const,
              upvoteCount: item.upvoteCount ?? 0,
              viewerHasUpvoted: Boolean(item.viewerHasUpvoted),
            }))
          : [];
      const tgItems: CommentItem[] =
        tgRes.status === "fulfilled"
          ? nest(
              (tgRes.value.items ?? []).map((item) => ({ ...item, source: "telegram" as const })),
            )
          : [];

      const merged = [...ghItems, ...tgItems].toSorted(
        (a, b) => a.createdAt - b.createdAt || a.id - b.id,
      );
      setItems(merged);
      setStatus("");
    },
    [slug],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const client = await waitForTelegram();
      if (!client || cancelled) {
        setStatus("未检测到 Telegram 环境。");
        return;
      }
      setTg(client);
      try {
        const settings = await callEndpoint<{ enabled: boolean }>(
          client,
          "notificationSettings",
          {},
        );
        if (!cancelled) {
          setNotify(settings.enabled !== false);
        }
      } catch {}
      await refresh(client);
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  useEffect(() => {
    const target = sectionRef.current;
    if (!target) {
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        setComposerVisible(Boolean(entry?.isIntersecting));
      },
      { threshold: 0.05 },
    );
    io.observe(target);
    return () => io.disconnect();
  }, []);

  const submit = async () => {
    if (!tg) {
      return;
    }
    const text = value.trim();
    if (!text) {
      return;
    }
    setBusy(true);
    setStatus("正在发送…");
    try {
      await callEndpoint(tg, "commentsAdd", { body: text, slug });
      setValue("");
      await refresh(tg);
    } catch (error) {
      setStatus(`发送失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const onNotifyChange = async (enabled: boolean) => {
    setNotify(enabled);
    if (!tg) {
      return;
    }
    try {
      await callEndpoint(tg, "notificationSettings", { enabled });
    } catch {}
  };

  const rootItems = items;

  return (
    <div ref={sectionRef} className="space-y-4 pb-28">
      {status ? <p className="text-sm text-muted-foreground">{status}</p> : null}
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <input
          type="checkbox"
          checked={notify}
          onChange={(e) => void onNotifyChange(e.target.checked)}
        />
        接收评论回复通知（Telegram）
      </label>

      <div className="space-y-3">
        {rootItems.map((item) =>
          tg ? (
            <CommentCard
              key={`${item.source}-${item.id}`}
              item={item}
              tg={tg}
              slug={slug}
              onRefresh={async () => {
                await refresh(tg);
              }}
            />
          ) : null,
        )}
        {rootItems.length === 0 && !status ? (
          <p className="text-sm text-muted-foreground py-6 text-center">还没有评论。</p>
        ) : null}
      </div>

      <div ref={endRef} />

      {composerVisible ? (
        <div className="fixed inset-x-0 bottom-0 z-50 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className="mx-auto flex max-w-3xl gap-2 p-3">
            <Textarea
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="写评论…"
              rows={1}
              className="min-h-10 resize-none"
            />
            <Button type="button" onClick={submit} disabled={busy || !value.trim() || !tg}>
              发送
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
