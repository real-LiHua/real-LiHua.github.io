export interface ArticleMetadataInput {
  publishedAt: Date;
  updatedAt?: Date;
  series?: { title: string };
  tags: { name: string }[];
}

export interface ArticleMetadataOptions {
  author?: string;
}

export interface ArticleMetadata {
  publishedTime: Date;
  modifiedTime: Date;
  author?: string;
  section?: string;
  tags: string[];
}

export const buildArticleMetadata = (
  input: ArticleMetadataInput,
  options: ArticleMetadataOptions = {},
): ArticleMetadata => {
  const author = options.author?.trim(),
    section = input.series?.title.trim(),
    tags = input.tags.map((tag) => tag.name.trim()).filter((name) => name.length > 0);

  const metadata: ArticleMetadata = {
    modifiedTime: input.updatedAt ?? input.publishedAt,
    publishedTime: input.publishedAt,
    tags,
  };
  if (author !== undefined && author !== "") {
    metadata.author = author;
  }
  if (section !== undefined && section !== "") {
    metadata.section = section;
  }
  return metadata;
};
