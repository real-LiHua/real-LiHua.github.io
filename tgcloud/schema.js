import { table, integer, text, index } from "sdk/db";

// Your database tables go here as named exports. Deploying this file registers the
// schema; applying the changes (a migration) updates the database.

export const comments = table(
  "comments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    slug: text("slug").notNull(),
    tgUserId: integer("tg_user_id").notNull(),
    nickname: text("nickname").notNull(),
    body: text("body").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => ({
    slugCreatedIdx: index("idx_comments_slug_created").on(t.slug, t.createdAt),
  }),
);
