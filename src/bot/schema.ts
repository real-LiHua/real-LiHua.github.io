import { index, integer, table, text } from "sdk/db";

// Your database tables go here as named exports. Deploying this file registers the
// Schema; applying the changes (a migration) updates the database.

export const comments = table(
  "comments",
  {
    authorLogin: text("author_login"),
    avatarUrl: text("avatar_url"),
    body: text("body").notNull(),
    authorLogin: text("author_login").notNull(),
    createdAt: integer("created_at").notNull(),
    id: integer("id").primaryKey({ autoIncrement: true }),
    slug: text("slug").notNull(),
    tgUserId: integer("tg_user_id").notNull(),
  },
  (columns) => ({
    slugCreatedIdx: index("idx_comments_slug_created").on(columns.slug, columns.createdAt),
  }),
);
