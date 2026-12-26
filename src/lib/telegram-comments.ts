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

export interface NestableComment {
  id: number;
  parentId?: number | null;
}

type NestedCommentNode<Item extends NestableComment> = Item & {
  replies: NestedCommentNode<Item>[];
};

/**
 * Rebuild a flat comment list (each item carries its parentId) into a nested
 * tree, preserving every other field on the item. Items without a parentId
 * become roots; a reply whose parent is missing is kept as a root so it is not
 * silently dropped.
 *
 * @param {readonly Item[]} items - Flat comments, each carrying its parentId.
 * @returns {NestedCommentNode<Item>[]} The nested roots, with each item's replies populated.
 */
export const nestCommentItems = <Item extends NestableComment>(
  items: readonly Item[],
): NestedCommentNode<Item>[] => {
  const nodes = new Map<number, NestedCommentNode<Item>>();
  const roots: NestedCommentNode<Item>[] = [];

  for (const item of items) {
    const node = { ...item, replies: [] as NestedCommentNode<Item>[] };
    nodes.set(item.id, node);
    if (item.parentId === null || item.parentId === undefined) {
      roots.push(node);
    }
  }

  for (const item of items) {
    const { parentId } = item;
    if (parentId !== null && parentId !== undefined) {
      const parent = nodes.get(parentId);
      const node = nodes.get(item.id);
      if (parent && node) {
        parent.replies.push(node);
      } else if (node) {
        roots.push(node);
      }
    }
  }

  return roots;
};
