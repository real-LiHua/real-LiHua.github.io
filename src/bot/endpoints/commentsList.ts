import { EndpointError, db } from "sdk";
import { asc, eq } from "sdk/db";

import { isValidCommentSlug } from "../lib/comment-slug.js";
import { comments } from "../schema.js";
import { notifyError } from "../lib/notify-error.js";

type EndpointInput = Record<string, unknown>;

interface EndpointContext {
  initData?: { user?: { id?: unknown } } & Record<string, unknown>;
}

const requireCurrentTgUserId = (ctx: EndpointContext | undefined): number | null => {
  const user = ctx?.initData?.user;
  return typeof user?.id === "number" && Number.isInteger(user.id) ? user.id : null;
};

export default async function commentsList(
  input?: EndpointInput,
  ctx?: EndpointContext,
): Promise<{
  items: {
    authorLogin: string;
    avatarUrl?: string;
    body: string;
    createdAt: number;
    id: number;
    isOwn: boolean;
    parentId: number | null;
    slug: string;
  }[];
}> {
  try {
    const slug = input?.slug;
    if (!isValidCommentSlug(slug)) {
      throw new EndpointError("Invalid slug", { code: "BAD_INPUT" });
    }

    const currentTgUserId = requireCurrentTgUserId(ctx);

    const rows = await db
      .select({
        authorLogin: comments.authorLogin,
        avatarUrl: comments.avatarUrl,
        body: comments.body,
        createdAt: comments.createdAt,
        id: comments.id,
        nickname: comments.nickname,
        parentId: comments.parentId,
        slug: comments.slug,
        tgUserId: comments.tgUserId,
      })
      .from(comments)
      .where(eq(comments.slug, slug))
      .orderBy(asc(comments.createdAt), asc(comments.id))
      .all();

    return {
      items: rows.map((row) => ({
        authorLogin: row.authorLogin ?? row.nickname,
        avatarUrl: row.avatarUrl,
        body: row.body,
        createdAt: row.createdAt,
        id: row.id,
        isOwn: currentTgUserId !== null && row.tgUserId === currentTgUserId,
        parentId: row.parentId,
        slug: row.slug,
      })),
    };
  } catch (error) {
    await notifyError("commentsList", error);
    throw error;
  }
}
