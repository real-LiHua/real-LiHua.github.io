export interface TelegramCommentUserLike {
  id?: unknown;
  first_name?: unknown;
  last_name?: unknown;
  username?: unknown;
}

export interface TelegramCommentInput {
  slug?: unknown;
  body?: unknown;
}

export interface NormalizedTelegramComment {
  slug: string;
  body: string;
}

export interface TelegramCommentRecord {
  id: number;
  slug: string;
  authorLogin: string;
  body: string;
  createdAt: number;
  avatarUrl?: string;
}

const POST_SLUG_PATTERN = /^\/posts\/[A-Za-z0-9._~-]+\/$/u;
const EXTRA_COMMENT_SLUGS = new Set(["/lab/comments/"]);
export const TELEGRAM_COMMENT_MAX_LENGTH = 1000;

export const isValidPostSlug = (value: unknown): value is string =>
  typeof value === "string" && (POST_SLUG_PATTERN.test(value) || EXTRA_COMMENT_SLUGS.has(value));

export const normalizeCommentBody = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > TELEGRAM_COMMENT_MAX_LENGTH) {
    return null;
  }
  return trimmed;
};

export const normalizeTelegramCommentInput = (
  input: TelegramCommentInput,
): NormalizedTelegramComment | null => {
  if (!isValidPostSlug(input.slug)) {
    return null;
  }
  const body = normalizeCommentBody(input.body);
  if (body === null) {
    return null;
  }
  return { body, slug: input.slug };
};

export const nicknameFromTelegramUser = (
  user: TelegramCommentUserLike | null | undefined,
): string => {
  if (!user || typeof user !== "object") {
    return "未知用户";
  }
  const first = typeof user.first_name === "string" ? user.first_name.trim() : "",
    last = typeof user.last_name === "string" ? user.last_name.trim() : "",
    full = [first, last].filter(Boolean).join(" ").trim();
  if (full) {
    return full;
  }
  const username = typeof user.username === "string" ? user.username.trim() : "";
  if (username) {
    return `@${username}`;
  }
  return "未知用户";
};

export const getTelegramUserId = (
  user: TelegramCommentUserLike | null | undefined,
): number | null => {
  if (!user || typeof user !== "object") {
    return null;
  }
  const { id } = user as { id?: unknown };
  return typeof id === "number" && Number.isInteger(id) ? id : null;
};
