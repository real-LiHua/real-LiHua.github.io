import { EndpointError, db } from "sdk";
import { eq } from "sdk/db";

import { comments } from "../schema.js";
import { notifyError } from "../lib/notify-error.js";

type EndpointInput = Record<string, unknown>;

const MAX_BODY_LENGTH = 1000;

const normalizeBody = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > MAX_BODY_LENGTH) {
    return null;
  }
  return trimmed;
};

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

interface CommentRow {
  authorLogin: string;
  avatarUrl?: string;
  body: string;
  createdAt: number;
  id: number;
  slug: string;
  tgUserId: number;
}

export default async function commentsEdit(
  input?: EndpointInput,
  ctx?: EndpointContext,
): Promise<{ item: CommentRow | undefined }> {
  try {
    const tgUserId = requireTgUserId(ctx);
    const id = input?.id;
    if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) {
      throw new EndpointError("Invalid comment id", { code: "BAD_INPUT" });
    }
    const body = normalizeBody(input?.body);
    if (body === null) {
      throw new EndpointError("Invalid body", { code: "BAD_INPUT" });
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
      throw new EndpointError("Not allowed to edit this comment", { code: "FORBIDDEN" });
    }

    await db.update(comments).set({ body }).where(eq(comments.id, id));

    const [item] = await db
      .select({
        authorLogin: comments.authorLogin,
        avatarUrl: comments.avatarUrl,
        body: comments.body,
        createdAt: comments.createdAt,
        id: comments.id,
        slug: comments.slug,
        tgUserId: comments.tgUserId,
      })
      .from(comments)
      .where(eq(comments.id, id))
      .all();

    if (!item) {
      throw new EndpointError("Comment not found", { code: "NOT_FOUND" });
    }
    return { item };
  } catch (error) {
    await notifyError("commentsEdit", error);
    throw error;
  }
}
