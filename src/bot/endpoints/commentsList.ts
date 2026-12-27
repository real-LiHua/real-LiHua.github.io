import { EndpointError, db } from "sdk";
import { asc, eq } from "sdk/db";

import { isValidCommentSlug } from "../lib/comment-slug.js";
import { commentUpvotes, comments } from "../schema.js";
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

    const commentIds = rows.map((r) => r.id);
    const upvoteRows =
      commentIds.length > 0
        ? (
            await Promise.all(
              commentIds.map((commentId) =>
                db
                  .select({
                    commentId: commentUpvotes.commentId,
                    tgUserId: commentUpvotes.tgUserId,
                  })
                  .from(commentUpvotes)
                  .where(eq(commentUpvotes.commentId, commentId))
                  .all(),
              ),
            )
          ).flat()
        : [];

    const upvoteCountMap = new Map<number, number>();
    const viewerUpvotedSet = new Set<number>();
    for (const u of upvoteRows) {
      upvoteCountMap.set(u.commentId, (upvoteCountMap.get(u.commentId) ?? 0) + 1);
      if (currentTgUserId !== null && u.tgUserId === currentTgUserId) {
        viewerUpvotedSet.add(u.commentId);
      }
    }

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
        upvoteCount: upvoteCountMap.get(row.id) ?? 0,
        viewerHasUpvoted: viewerUpvotedSet.has(row.id),
      })),
    };
  } catch (error) {
    await notifyError("commentsList", error);
    throw error;
  }
}
