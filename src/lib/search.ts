import { create, insertMultiple, save, type RawData } from "@orama/orama";
import { toString } from "mdast-util-to-string";
import { markdownToMdast } from "satteri";

import { searchSchema } from "./search-config";
import { createSearchTokenizer } from "./search-tokenizer";

export interface SearchablePost {
  id: string;
  body?: string;
  data: {
    title: string;
    description: string;
    tags: { name: string }[];
  };
}

export interface SearchDocument {
  title: string;
  description: string;
  body: string;
  tags: string;
  url: string;
}

export function createSearchDatabase(): ReturnType<typeof create> {
  return create({
    components: { tokenizer: createSearchTokenizer() },
    schema: searchSchema,
  });
}

export function stripMarkdownForSearch(markdown: string): string {
  return toString(markdownToMdast(markdown), { includeHtml: false })
    .replaceAll(/\s+/gu, " ")
    .trim();
}

export async function buildSearchIndex(posts: SearchablePost[]): Promise<RawData> {
  const database = createSearchDatabase();

  await insertMultiple(
    database,
    posts.map((post): SearchDocument => ({
      body: stripMarkdownForSearch(post.body ?? ""),
      description: post.data.description,
      tags: post.data.tags.map((tag) => tag.name).join(" "),
      title: post.data.title,
      url: `/posts/${post.id}/`,
    })),
  );

  return save(database);
}
