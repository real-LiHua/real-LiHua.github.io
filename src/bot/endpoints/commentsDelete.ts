import { EndpointError, db } from "sdk";
import { eq } from "sdk/db";

import { comments } from "../schema.js";
import { collectSubtreeIds } from "../lib/comment-tree.js";
import { notifyError } from "../lib/notify-error.js";

type EndpointInput = Record<string, unknown>;

interface EndpointContext {
  initData?: { user?: { id?: unknown } } & Record<string, unknown>;
}

const requireTgUserId = (ctx: EndpointContext | undefined): number => {
  const user = ctx?.initData?.user;
  const tgUserId = typeof user?.id === "number" && Number.isInteger(user.id) ? user.id : null;
  if (tgUserId === null) {
    throw new EndpointError("User identity is unavailable", { code: "NO_USER" });
  }
  return tgUserId;
};

export default async function commentsDelete(
  input?: EndpointInput,
  ctx?: EndpointContext,
): Promise<{ ok: boolean }> {
  try {
    const tgUserId = requireTgUserId(ctx);
    const id = input?.id;
    if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) {
      throw new EndpointError("Invalid comment id", { code: "BAD_INPUT" });
    }

    // 先查询确认评论存在且属于当前用户
    const target = await db
      .select({
        id: comments.id,
        slug: comments.slug,
        tgUserId: comments.tgUserId,
      })
      .from(comments)
      .where(eq(comments.id, id))
      .get();

    if (!target) {
      throw new EndpointError("Comment not found", { code: "NOT_FOUND" });
    }
    if (target.tgUserId !== tgUserId) {
      throw new EndpointError("Not allowed to delete this comment", { code: "FORBIDDEN" });
    }

    // 级联删除：收集该评论及其所有后代（按帖子范围），先删后代再删根节点。
    const rows = await db
      .select({ id: comments.id, parentId: comments.parentId })
      .from(comments)
      .where(eq(comments.slug, target.slug))
      .all();

    const [rootId, ...descendantIds] = collectSubtreeIds(id, rows);
    for (const descendantId of descendantIds) {
      await db.delete(comments).where(eq(comments.id, descendantId)).run();
    }
    await db.delete(comments).where(eq(comments.id, rootId)).run();

    return { ok: true };
  } catch (error) {
    await notifyError("commentsDelete", error);
    throw error;
  }
}
