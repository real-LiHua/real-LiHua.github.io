import rss from "@astrojs/rss";
import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { assertUniqueSeriesPositions } from "../lib/content-validation";
import { createRssItems } from "../lib/rss-items";

export const prerender = true;

export const GET: APIRoute = async (context) => {
  if (process.env.TELEGRAM_BUILD === "true") {
    return new Response(null, { status: 404 });
  }

  if (!context.site) {
    throw new Error("The Astro site URL must be configured to generate RSS.");
  }

  const posts = await getCollection("posts");
  assertUniqueSeriesPositions(posts);

  return rss({
    description: "博客新文章 RSS 订阅",
    items: createRssItems(posts, context.site),
    site: context.site,
    title: "文章订阅",
  });
};
