import { EndpointError, db } from "sdk";
import { asc, eq } from "sdk/db";

import { comments } from "../schema.js";

type EndpointInput = Record<string, unknown>;

interface EndpointContext {
  initData?: { user?: { id?: unknown } } & Record<string, unknown>;
}

const POST_SLUG_PATTERN = /^\/posts\/[A-Za-z0-9._~-]+\/$/u,
  isValidPostSlug = (value: unknown): value is string =>
    typeof value === "string" && POST_SLUG_PATTERN.test(value);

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
    slug: string;
  }[];
}> {
  const slug = input?.slug;
  if (!isValidPostSlug(slug)) {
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
      slug: row.slug,
    })),
  };
}
