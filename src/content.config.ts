import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const tagSchema = z.object({
  name: z.string(),
  slug: z.string().regex(slugPattern),
});
const seriesSchema = z.object({
  id: z.string().regex(slugPattern),
  order: z.number().int().positive(),
  title: z.string(),
});
// Preview sample posts live in `tests/fixtures/posts/` so the test suite has
// Deterministic content. They MUST NOT be deployed: `src/content/posts/`
// (a git submodule in production) is the only content source in CI builds.
// GitHub Actions sets CI=true, so fixture routes never reach production.
const includeFixturePosts = process.env.CI === undefined || process.env.CI === "";
const postsBasePrefix = /^(?:src\/content\/posts|tests\/fixtures\/posts)\//u;
const posts = defineCollection({
  loader: glob({
    base: "./",
    // Both directories share the flat slug scheme, so strip the directory
    // Prefix to keep ids (and /posts/<slug>/ routes) identical to before.
    generateId: ({ entry }) => entry.replace(postsBasePrefix, "").replace(/\.mdx?$/u, ""),
    pattern: includeFixturePosts
      ? ["src/content/posts/**/*.{md,mdx}", "tests/fixtures/posts/**/*.{md,mdx}"]
      : ["src/content/posts/**/*.{md,mdx}"],
  }),
  schema: z.object({
    description: z.string(),
    publishedAt: z.coerce.date(),
    readingTime: z.string(),
    series: seriesSchema.optional(),
    tags: z.array(tagSchema).default([]),
    title: z.string(),
  }),
});

export const collections = { posts };
