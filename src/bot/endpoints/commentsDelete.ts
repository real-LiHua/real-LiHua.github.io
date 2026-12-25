import { EndpointError, db } from "sdk";
import { eq } from "sdk/db";

import { comments } from "../schema.js";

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
  const tgUserId = requireTgUserId(ctx);
  const id = input?.id;
  if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) {
    throw new EndpointError("Invalid comment id", { code: "BAD_INPUT" });
  }

  // 先查询确认评论存在且属于当前用户
  const existing = await db
    .select({ id: comments.id, tgUserId: comments.tgUserId })
    .from(comments)
    .where(eq(comments.id, id))
    .get();

  if (!existing) {
    throw new EndpointError("Comment not found", { code: "NOT_FOUND" });
  }
  if (existing.tgUserId !== tgUserId) {
    throw new EndpointError("Not allowed to delete this comment", { code: "FORBIDDEN" });
  }

  await (db as any).delete(comments).where(eq(comments.id, id)).run();

  return { ok: true };
}
