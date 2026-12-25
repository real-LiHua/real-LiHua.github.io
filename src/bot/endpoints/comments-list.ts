import { EndpointError, db } from "sdk";
import { asc, eq } from "sdk/db";

import { comments } from "../schema.js";

type EndpointInput = Record<string, unknown>;

const POST_SLUG_PATTERN = /^\/posts\/[A-Za-z0-9._~-]+\/$/u,
  isValidPostSlug = (value: unknown): value is string =>
    typeof value === "string" && POST_SLUG_PATTERN.test(value);

export default async function commentsList(input?: EndpointInput): Promise<{
  items: { authorLogin: string; avatarUrl?: string; body: string; createdAt: number; id: number; slug: string; tgUserId: number }[];
}> {
  const slug = input?.slug;
  if (!isValidPostSlug(slug)) {
    throw new EndpointError("Invalid slug", { code: "BAD_INPUT" });
  }

  const rows = await db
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
    .where(eq(comments.slug, slug))
    .orderBy(asc(comments.createdAt), asc(comments.id))
    .all();

  return { items: rows };
}
