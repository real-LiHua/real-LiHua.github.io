import type { APIRoute } from "astro";
import { OGImageRoute } from "astro-og-canvas";
import { getCollection } from "astro:content";

import { assertUniqueSeriesPositions } from "../../lib/content-validation";
import { ogImageOptions, type OgImageContent } from "../../lib/og-image";
import { byNewestFirst } from "../../lib/post-dates";

// OpenGraph images are generated once at build time, even though the site is
// Served on demand by the Node adapter.
export const prerender = true;

const collection = await getCollection("posts");
const posts = collection.toSorted(byNewestFirst);
assertUniqueSeriesPositions(posts);

const tags = new Map(
    posts.flatMap((post) => post.data.tags.map((topic) => [topic.slug, topic.name] as const)),
  ),
  series = new Map(
    posts.flatMap((post) =>
      post.data.series ? [[post.data.series.id, post.data.series.title] as const] : [],
    ),
  ),
  pages: Record<string, OgImageContent> = {
    index: {
      description: "个人博客阅读预览。",
      title: "李华的博客",
    },
    posts: {
      description: "按时间排列的文章索引与筛选。",
      title: "文章",
    },
    series: {
      description: "按主题串联的系列文章。",
      title: "文章系列",
    },
    tags: {
      description: "按标签浏览文章。",
      title: "标签",
    },
  };

for (const post of posts) {
  pages[`posts/${post.id}`] = {
    description: post.data.description,
    title: post.data.title,
  };
}

for (const [slug, name] of tags) {
  pages[`tags/${slug}`] = {
    description: `「${name}」标签下的文章。`,
    title: name,
  };
}

for (const [id, title] of series) {
  pages[`series/${id}`] = {
    description: `系列文章：${title}。`,
    title,
  };
}

const ogRoute = await OGImageRoute({
  getImageOptions: (_path, page) => ogImageOptions(page),
  pages,
});

export const { getStaticPaths } = ogRoute;

// `OGImageRoute` returns the encoded image without a content type. Static
// Builds serve the prerendered file with `image/png`; the dev server and any
// On-demand rendering need the header set explicitly.
export const GET: APIRoute = async (context) => {
  const response = await ogRoute.GET(context);
  response.headers.set("Content-Type", "image/png");
  return response;
};
