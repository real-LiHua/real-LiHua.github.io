import { db, EndpointError } from "sdk";
import { asc, eq } from "sdk/db";
import { comments } from "../schema.js";

const POST_SLUG_PATTERN = /^\/posts\/[A-Za-z0-9._~-]+\/$/u;

const isValidPostSlug = (value) => typeof value === "string" && POST_SLUG_PATTERN.test(value);

export default async function (input) {
  const slug = input?.slug;
  if (!isValidPostSlug(slug)) {
    throw new EndpointError("Invalid slug", { code: "BAD_INPUT" });
  }

  const rows = await db
    .select({
      id: comments.id,
      slug: comments.slug,
      nickname: comments.nickname,
      body: comments.body,
      createdAt: comments.createdAt,
    })
    .from(comments)
    .where(eq(comments.slug, slug))
    .orderBy(asc(comments.createdAt), asc(comments.id))
    .all();

  return { items: rows };
}
