import type { RSSFeedItem } from "@astrojs/rss";
import { getPostDates, type PostDateSource } from "./post-dates";

export interface FeedPost extends PostDateSource {
  id: string;
  data: {
    title: string;
    description: string;
    publishedAt: Date;
  };
}

export function createRssItems(posts: FeedPost[], site: URL): RSSFeedItem[] {
  return posts
    .toSorted(
      (first, second) =>
        getPostDates(second).publishedAt.valueOf() - getPostDates(first).publishedAt.valueOf() ||
        first.id.localeCompare(second.id),
    )
    .map((post) => {
      const dates = getPostDates(post);
      return {
        description: post.data.description,
        link: new URL(`/posts/${post.id}/`, site).href,
        pubDate: dates.publishedAt,
        title: post.data.title,
      };
    });
}
