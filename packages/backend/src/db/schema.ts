import { sql } from "drizzle-orm";
import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const isoNow = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

/**
 * Users are identified by their OIDC identity: the `(issuer, subject)` pair is
 * the stable key. Profile fields are mirrored from the ID token/userinfo claims
 * so the app can render a name and later attach subscriptions to a row.
 */
export const users = sqliteTable(
  "users",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    issuer: text("issuer").notNull(),
    subject: text("subject").notNull(),
    email: text("email"),
    username: text("username").notNull(),
    name: text("name"),
    groups: text("groups"),
    createdAt: text("created_at").notNull().default(isoNow),
    updatedAt: text("updated_at").notNull().default(isoNow),
    lastLoginAt: text("last_login_at"),
  },
  (table) => [uniqueIndex("users_issuer_subject_unique").on(table.issuer, table.subject)],
);

export type UserRow = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
