const POST_SLUG_PATTERN = /^\/posts\/[A-Za-z0-9._~-]+\/$/u;
const EXTRA_COMMENT_SLUGS = new Set(["/lab/comments/"]);

export const isValidCommentSlug = (value: unknown): value is string =>
  typeof value === "string" && (POST_SLUG_PATTERN.test(value) || EXTRA_COMMENT_SLUGS.has(value));
