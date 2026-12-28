import { EndpointError, cache, fetch } from "sdk";

import { isValidCommentSlug } from "../lib/comment-slug.js";
import { notifyError } from "../lib/notify-error.js";

const GISCUS_REPO = "real-LiHua/real-LiHua.github.io";
const GISCUS_CATEGORY = "Announcements";
const CACHE_TTL_SECONDS = 120;
const NOT_FOUND_TTL_SECONDS = 60;
const MAX_CACHE_BYTES = 60_000;

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
};

interface GiscusComment {
  author?: { login?: string; avatarUrl?: string };
  bodyHTML?: string;
  createdAt?: string;
  id: string;
  replies?: GiscusComment[];
}

interface GiscusApiResult {
  discussion?: { comments?: GiscusComment[] };
}

export interface GitHubCommentItem {
  authorLogin: string;
  avatarUrl?: string;
  body: string;
  createdAt: number;
  id: string;
  slug: string;
}

const MAX_CODE_POINT = 1_114_111;

const decodeEntities = (text: string): string =>
  text.replaceAll(/&(?<entity>#x[0-9A-F]+|#\d+|[a-z]+);/giu, (match, ...rest: unknown[]) => {
    const { entity } = rest.at(-1) as { entity: string };
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return code > 0 && code <= MAX_CODE_POINT ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith("#")) {
      const code = Math.trunc(Number(entity.slice(1)));
      return code > 0 && code <= MAX_CODE_POINT ? String.fromCodePoint(code) : match;
    }
    return HTML_ENTITIES[entity.toLowerCase()] ?? match;
  });

const htmlToText = (html: string): string =>
  decodeEntities(
    html.replaceAll(/<(?:br|\/p|\/div|\/li|\/h[1-6])\s*\/?>/giu, "\n").replaceAll(/<[^>]*>/gu, ""),
  ).trim();

const isoToUnixSeconds = (iso?: string): number => {
  const ms = iso === undefined ? Number.NaN : new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : Math.floor(ms / 1000);
};

function flattenGiscusComments(comments: GiscusComment[], slug: string): GitHubCommentItem[] {
  const result: GitHubCommentItem[] = [];
  for (const comment of comments) {
    result.push({
      authorLogin: comment.author?.login ?? "ghost",
      avatarUrl: comment.author?.avatarUrl,
      body: htmlToText(comment.bodyHTML ?? ""),
      createdAt: isoToUnixSeconds(comment.createdAt),
      id: comment.id,
      slug,
    });
    if (comment.replies && comment.replies.length > 0) {
      result.push(...flattenGiscusComments(comment.replies, slug));
    }
  }
  return result;
}

const setCacheIfSmall = async (
  key: string,
  items: GitHubCommentItem[],
  ttl: number,
): Promise<void> => {
  if (JSON.stringify(items).length <= MAX_CACHE_BYTES) {
    await cache.set(key, items, { ttl });
  }
};

export default async function githubComments(input?: Record<string, unknown>): Promise<{
  items: GitHubCommentItem[];
}> {
  try {
    const slug = input?.slug;
    if (!isValidCommentSlug(slug)) {
      throw new EndpointError("Invalid slug", { code: "BAD_INPUT" });
    }

    const cacheKey = `giscus-comments:${slug}`;
    const cached = await cache.get<GitHubCommentItem[]>(cacheKey);
    if (Array.isArray(cached)) {
      return { items: cached };
    }

    // Giscus pathname mapping strips the leading slash and keeps the trailing one.
    const term = slug.replace(/^\/+/u, "");
    const params = [
      ["category", GISCUS_CATEGORY],
      ["first", "15"],
      ["number", "0"],
      ["repo", GISCUS_REPO],
      ["strict", "true"],
      ["term", term],
    ]
      .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
      .join("&");
    const response = await fetch(`https://giscus.app/api/discussions?${params}`);
    // "Discussion not found" means the page has no GitHub discussion yet.
    if (response.status === 404) {
      await setCacheIfSmall(cacheKey, [], NOT_FOUND_TTL_SECONDS);
      return { items: [] };
    }
    if (!response.ok) {
      throw new EndpointError(`giscus API ${response.status}`, { code: "UPSTREAM_ERROR" });
    }

    const data = (await response.json()) as GiscusApiResult;
    const items = flattenGiscusComments(data.discussion?.comments ?? [], slug);
    await setCacheIfSmall(cacheKey, items, CACHE_TTL_SECONDS);
    return { items };
  } catch (error) {
    await notifyError("githubComments", error);
    throw error;
  }
}
