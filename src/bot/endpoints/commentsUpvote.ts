import { EndpointError, db } from "sdk";
import { eq } from "sdk/db";

import { isValidCommentSlug } from "../lib/comment-slug.js";
import { commentUpvotes, comments } from "../schema.js";
import { notifyError } from "../lib/notify-error.js";

type EndpointInput = Record<string, unknown>;

interface EndpointContext {
  initData?: { user?: { id?: unknown } } & Record<string, unknown>;
}

const requireCurrentTgUserId = (ctx: EndpointContext | undefined): number => {
  const user = ctx?.initData?.user;
  const id = typeof user?.id === "number" && Number.isInteger(user.id) ? user.id : null;
  if (id === null) {
    throw new EndpointError("User identity is unavailable", { code: "NO_USER" });
  }
  return id;
};

export default async function commentsUpvote(
  input?: EndpointInput,
  ctx?: EndpointContext,
): Promise<{ upvoted: boolean; upvoteCount: number }> {
  try {
    const slug = input?.slug;
    if (!isValidCommentSlug(slug)) {
      throw new EndpointError("Invalid slug", { code: "BAD_INPUT" });
    }
    const commentId = input?.commentId;
    if (typeof commentId !== "number" || !Number.isInteger(commentId) || commentId <= 0) {
      throw new EndpointError("Invalid comment id", { code: "BAD_INPUT" });
    }

    const currentTgUserId = requireCurrentTgUserId(ctx);

    const comment = await db
      .select({ id: comments.id, slug: comments.slug })
      .from(comments)
      .where(eq(comments.id, commentId))
      .get();

    if (!comment || comment.slug !== slug) {
      throw new EndpointError("Comment not found", { code: "NOT_FOUND" });
    }

    const rows = await db
      .select({ id: commentUpvotes.id, tgUserId: commentUpvotes.tgUserId })
      .from(commentUpvotes)
      .where(eq(commentUpvotes.commentId, commentId))
      .all();

    const myRow = rows.find((r: { tgUserId: number }) => r.tgUserId === currentTgUserId);

    if (myRow) {
      await db.delete(commentUpvotes).where(eq(commentUpvotes.id, myRow.id)).run();
    } else {
      await db
        .insert(commentUpvotes)
        .values({ commentId, createdAt: Math.floor(Date.now() / 1000), tgUserId: currentTgUserId })
        .run();
    }

    const countRows = await db
      .select({ id: commentUpvotes.id })
      .from(commentUpvotes)
      .where(eq(commentUpvotes.commentId, commentId))
      .all();

    return { upvoteCount: countRows.length, upvoted: !myRow };
  } catch (error) {
    await notifyError("commentsUpvote", error);
    throw error;
  }
}
